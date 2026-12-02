# Research behind Wam Scanline

Wam Scanline is a first-party TypeScript solver for finite rectangular waterjet sheets. Most irregular nesting papers minimize the length of a single strip. A waterjet job can have several finite sheets, with requested quantities, cutting clearances and optional complete sets. Two layouts of the same strip length can require different numbers of sheets. Wam Local compares actual placements by copies placed, occupied sheets and then the job's footprint objective.

## Geometry and placement

1. **Chehrazad, Roose and Wauters, “A fast and scalable bottom-left-fill algorithm to solve nesting problems using a semi-discrete representation.”** Their line-segment representation makes repeated collision tests inexpensive while extending segments to cover geometry between sample lines. Our implementation reserves the union of the midline interior and boundary projections across each band. This captures narrow ribs and leaves space inside concavities. [Paper](https://arxiv.org/abs/2103.08739)
2. **Dowsland, Vaid and Dowsland, “An algorithm for polygon placement using a bottom-left strategy.”** A new piece can fit behind the current packing front. Scanline keeps every occupied interval on each band and searches the gaps between them. Their exact bottom-left construction uses no-fit polygons. Our band spacing makes the cross-scan search approximate. [Paper](https://doi.org/10.1016/S0377-2217(02)00131-5)
3. **Burke, Hellier, Kendall and Whitwell, “A New Bottom-Left-Fill Heuristic Algorithm for the Two-Dimensional Irregular Packing Problem.”** Their treatment of irregular parts with holes makes openings a distinct placement opportunity. Scanline includes contracted hole boundaries only when the job permits nesting inside holes. The CAM validator checks the resulting placements. [Paper](https://doi.org/10.1287/opre.1060.0293)
4. **Umetani and Murakami, “Coordinate descent heuristics for the irregular strip packing problem of rasterized shapes.”** Their double-scanline representation compresses runs of occupied pixels and permits efficient searches along each axis. We merge intervals and try both sweep axes. Positions along the sweep axis retain continuous coordinates. Their coordinate descent and corner detector are separate techniques. [Paper](https://arxiv.org/abs/2104.04525)
5. **Oliveira, Gomes and Ferreira, “TOPOS – A new constructive algorithm for nesting problems.”** They compare ways to select the next piece and orientation and to score partial layouts. We score the envelope after each candidate placement using the job's width, height or area objective. [Paper](https://doi.org/10.1007/s002910050105)
6. **Egeblad, Nielsen and Odgaard, “Fast neighborhood search for two- and three-dimensional nesting problems.”** Their neighborhood contains all horizontal or vertical translations of one piece. For a fixed band we search along a line, jumping to the first position a collision could clear. The paper also investigates guided local search over existing layouts. [Paper](https://www.sciencedirect.com/science/article/abs/pii/S037722170600302X)

## Ordering and multiple sheets

7. **Gomes and Oliveira, “A 2-exchange heuristic for nesting problems.”** Exchanging two entries in the placement sequence changes the layout constructed by the same placement rule. We exchange two part families in the best ordering found so far, using the run seed to select them. [Paper](https://www.sciencedirect.com/science/article/abs/pii/S0377221702001303)
8. **Song and Bennell, “Column generation and sequential heuristic procedure for solving an irregular shape cutting stock problem.”** A feasible cutting pattern can serve repeated demand across multiple sheets. Scanline replays a completed pattern while there are enough copies of every member, then searches the remainder. The paper solves a separate optimization problem to select pattern multiplicities. [Paper](https://eprints.soton.ac.uk/352258/1/Song%26Bennell_JORS_final.pdf)
9. **Bennell and Song, “A beam search implementation for the irregular shape packing problem.”** Keeping several partial sequences can rescue a promising ordering that initially scores poorly. We considered beam search for mixed jobs. The current solver bounds memory by exploring one ordering per pass and retaining the best result. [Paper](https://doi.org/10.1007/s10732-008-9095-x)

## Alternatives and validation

10. **Burke, Hellier, Kendall and Whitwell, “Irregular Packing Using the Line and Arc No-Fit Polygon.”** Native line-and-arc collision geometry can preserve curved contacts. Scanline starts with the same tessellated clearance geometry used by the application. Exact arc contact would require changes upstream of the solver. [Paper](https://doi.org/10.1287/opre.1090.0770)
11. **Imamichi, Yagiura and Nagamochi, “An iterated local search algorithm based on nonlinear programming for the irregular strip packing problem.”** Their separation step can recover feasible layouts after a move introduces overlap. This offers a different route to tighter layouts, with a nonlinear optimization step. Scanline builds feasible sheet patterns incrementally. [Paper](https://doi.org/10.1016/j.disopt.2009.04.002)
12. **Gardeyn, Wauters and Vanden Berghe, “Decoupling Geometry from Optimization in 2D Irregular Cutting and Packing Problems.”** An independent collision engine lets new search strategies share a feasibility contract. Our solver proposes placements to the existing Wam Local validator, which reconstructs the original parts and checks permitted rotations, stock boundaries and CAM spacing before ranking a result. [Paper](https://arxiv.org/abs/2508.08341)
13. **Nye, “Stamping strip layout for optimal raw material utilization.”** Repeating the same blank gives orientation and pitch an outsized influence on yield. Our finite-sheet adaptation tests alternating row offsets, calculates a safe distance between facing outlines and counts the copies that survive both sheet edges. This is a bounded pattern search. Nye's exact result concerns a different strip problem. [Paper](https://doi.org/10.1016/S0278-6125(01)80003-0)

## Implementation and scope

Each pass tries allowed orientations at a different band pitch or sweep direction. At a given band a collision rules out a continuous range of translations. The solver jumps over that range, so it can find free space behind an already placed outline. For complete sets it commits a round only after every included definition has a placement on that sheet. It remembers the best trial when the time budget expires.

For four or more identical copies the solver also tests straight and staggered rows. It calculates the row separation in physical units from the facing outlines of neighboring parts. Repeating a staggered pattern also requires clearance between every second row. This search shares the same time budget as the general placement search.

Automatic nesting starts Scanline in a separate worker on eligible jobs, alongside the existing solvers. The challenger uses identical rectangular stock, with a limit of 2,000 requested copies and a boundary-vertex budget. Locked placements, preserved layouts and shaped stock use the existing constrained search. Very fine angle settings are sampled across passes. A feature can be narrower than a band, so the conservative representation can miss a valid tight fit. Comparing independently validated candidates lets another solver win those cases.

## Repeating a comparison

Build the app and run the benchmark with drawing paths from any local directory.

```powershell
npm run build
node --import tsx scripts/benchmark-nesting.ts "C:\Drawings\part.dxf" "C:\Drawings\plate.step"
```

The benchmark runs eight copies of each drawing and two of each together on 460 × 305 mm stock with 8 mm margins and 4 mm spacing. It uses the normal DXF importer and the STEP importer's OpenCascade settings and face-selection logic. Each competition uses a six-second search budget, 90-degree rotations and the compactness objective. Its output records the seed, elapsed time, placements, sheets and summed bounding area for each valid trial. A smaller bounding area on the same number of sheets measures a tighter layout. Actual sheet consumption falls when the number of occupied sheets falls.

Add `--fill` to test **Fill one sheet** instead. The mixed fill requires equal quantities of every input part on that sheet.
