"""Offline nesting engines. All coordinates describe the same clearance polygons in mm."""
import json
import math
import os
import sys
import threading
import time


def box(points, angle):
    c, s = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    xs, ys = zip(*[(c*x - s*y, s*x + c*y) for x, y in points])
    return min(xs), min(ys), max(xs), max(ys)


def packing_solver(problem, seconds, _workers):
    import packingsolver.irregular as ps

    builder = ps.InstanceBuilder()
    builder.set_objective(ps.Objective.Knapsack if problem["bins"] == 1 else ps.Objective.BinPacking)
    builder.add_bin_type(ps.build_rectangle(problem["width"], problem["height"]), copies=problem["bins"])
    for group in problem["groups"]:
        builder.add_item_type(ps.build_shape(group["polygon"]), copies=group["count"],
                              allowed_rotations=[(a, a, False) for a in group["angles"]], profit=1)
    options = ps.OptimizeParameters()
    options.verbosity_level = 0
    options.time_limit = seconds()
    options.use_tree_search = True
    solution = ps.optimize(builder.build(), options).solution
    rows = []
    for i in range(solution.number_of_different_bins()):
        sheet = solution.bin(i)
        for _ in range(sheet.copies):
            index = len(rows)
            rows.append([[item.item_type_id, index, item.bl_corner.x, item.bl_corner.y, item.angle]
                         for item in sheet.items if not item.mirror])
    return [row for sheet in rows for row in sheet]


def sparrow(problem, seconds, workers):
    import spyrrow

    items = [spyrrow.Item(str(i), [tuple(pt) for pt in group["polygon"]], group["count"], group["angles"])
             for i, group in enumerate(problem["groups"])]
    instance = spyrrow.StripPackingInstance("sheet", problem["height"], items)
    config = spyrrow.StripPackingConfig(total_computation_time=max(1, int(seconds())), num_workers=workers,
                                        seed=problem["seed"], poly_simpl_tolerance=None)
    result = instance.solve(config)
    pending = []
    for item in result.placed_items:
        if item.reflected:
            raise ValueError("Unexpected reflected item")
        i = int(item.id)
        x, y = item.translation
        left, _, right, _ = box(problem["groups"][i]["polygon"], item.rotation)
        if right-left <= problem["width"] + 1e-6:
            pending.append((left+x, right+x, i, x, y, item.rotation))
    # A strip can cross any individual sheet boundary. Extract mutually compatible
    # windows and carry every straddling item forward to the next empty sheet.
    pending.sort()
    rows = []
    for sheet in range(problem["bins"]):
        if not pending:
            break
        start = pending[0][0]
        rest = []
        for record in pending:
            left, right, i, x, y, angle = record
            if right-start <= problem["width"] + 1e-6:
                rows.append([i, sheet, x-start, y, angle])
            else:
                rest.append(record)
        pending = rest
    return rows


def cp_sat(problem, seconds, workers):
    # The native CP-SAT interface avoids bringing pandas and numpy into the installer.
    from ortools.sat.python import cp_model_helper as cp
    model = cp.CpModelProto()
    precision = 1000
    width, height = [math.floor(problem[k]*precision) for k in ("width", "height")]
    bins = problem["bins"]

    def var(low, high):
        idx = len(model.variables)
        model.variables.add().domain.extend([low, high])
        return idx

    def linear(variables, coefficients, low, high, literal=None):
        constraint = model.constraints.add()
        if literal is not None:
            constraint.enforcement_literal.append(literal)
        constraint.linear.vars.extend(variables)
        constraint.linear.coeffs.extend(coefficients)
        constraint.linear.domain.extend([low, high])

    def interval(start, size, literal):
        idx = len(model.constraints)
        constraint = model.constraints.add()
        constraint.enforcement_literal.append(literal)
        iv = constraint.interval
        for expr in (iv.start, iv.end):
            expr.vars.append(start)
            expr.coeffs.append(1)
        iv.end.offset = size
        iv.size.offset = size
        return idx

    copies, xs, ys = [], [], []
    last_bin = var(0, bins-1)
    model.objective.vars.append(last_bin)
    model.objective.coeffs.append(1)
    # One wide strip with per-copy constraints keeping each box inside its selected sheet.
    for i, group in enumerate(problem["groups"]):
        orientations = {}
        for angle in group["angles"]:
            left, top, right, bottom = box(group["polygon"], angle)
            w, h = math.ceil((right-left)*precision-1e-7), math.ceil((bottom-top)*precision-1e-7)
            if 0 < w <= width and 0 < h <= height:
                orientations.setdefault((w, h), (angle, left, top))
        if not orientations:
            continue
        previous_bin = None
        for _ in range(group["count"]):
            b, x, y = var(0, bins-1), var(0, width*bins), var(0, height)
            linear([last_bin, b], [1, -1], 0, bins)
            if previous_bin is not None:
                linear([b, previous_bin], [1, -1], 0, bins)
            previous_bin = b
            options = {}
            for (w, h), orientation in orientations.items():
                enabled = var(0, 1)
                options[enabled] = orientation
                xs.append(interval(x, w, enabled))
                ys.append(interval(y, h, enabled))
                linear([x, b], [1, -width], 0, width-w, enabled)
                linear([y], [1], 0, height-h, enabled)
            linear(list(options), [1]*len(options), 1, 1)
            copies.append((i, b, x, y, options))
    constraint = model.constraints.add().no_overlap_2d
    constraint.x_intervals.extend(xs)
    constraint.y_intervals.extend(ys)
    wrapper = cp.SolveWrapper()
    parameters = cp.SatParameters()
    parameters.num_workers = workers
    parameters.random_seed = problem["seed"]
    parameters.max_time_in_seconds = seconds()
    wrapper.set_parameters(parameters)
    solution = wrapper.solve(model)
    if solution.status not in (cp.CpSolverStatus.FEASIBLE, cp.CpSolverStatus.OPTIMAL):
        return []
    v = solution.solution
    rows = []
    for i, b, x, y, options in copies:
        angle, left, top = next(info for flag, info in options.items() if v[flag])
        rows.append([i, v[b], (v[x]-width*v[b])/precision-left, v[y]/precision-top, angle])
    return rows


ENGINES = {"PackingSolver": packing_solver, "Sparrow": sparrow, "OR-Tools": cp_sat}


def main():
    request = json.loads(sys.stdin.buffer.readline(8_000_001))
    # If the invoking worker disappears, its pipe closes, including on cancellation.
    def parent_gone():
        sys.stdin.buffer.read(1)
        os._exit(0)
    threading.Thread(target=parent_gone, daemon=True).start()
    def seconds():
        return max(0.01, request["deadline"]/1000 - time.time() - 0.25)
    try:
        rows = ENGINES[request["engine"]](request["problem"], seconds, request.get("workers", 1))
        reply = {"rows": rows}
    except Exception as error:
        reply = {"error": str(error)}
    print(json.dumps(reply, allow_nan=False), flush=True)
    os._exit(0)


if __name__ == "__main__":
    main()
