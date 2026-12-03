import { useDisplayUnits } from "./display-units";

export interface NestingComparison {
  scope: string;
  winner: string;
  bestMethods: string[];
  objective: string;
  trials: {
    name: string;
    status: string;
    workers?: number;
    placed?: number;
    sheets?: number;
    measure?: number;
  }[];
}
export function NestingResults({ result }: { result: NestingComparison }) {
  const units = useDisplayUnits();
  const area = result.objective === "compact";
  return (
    <details className="nesting-results">
      <summary>
        Last {result.scope} nest ·{" "}
        {result.bestMethods.length ? result.winner : "No placement"}
        {result.bestMethods.length > 1 && " (tied)"}
      </summary>
      <table>
        <thead>
          <tr>
            <th>Method</th>
            <th>Copies</th>
            <th>Sheets used</th>
            <th>
              {area ? "Total bounding area" : `Total used ${result.objective}`}
            </th>
            <th>Workers</th>
          </tr>
        </thead>
        <tbody>
          {result.trials.map((t) => (
            <tr key={t.name}>
              <td>
                {t.name}
                {result.bestMethods.length > 1 &&
                  result.bestMethods.includes(t.name) &&
                  " · Tied best"}
              </td>
              {t.measure === undefined ? (
                <td colSpan={3}>{t.status}</td>
              ) : (
                <>
                  <td>{t.placed}</td>
                  <td>{t.sheets}</td>
                  <td>
                    {area
                      ? `${Number(units.toDisplayArea(t.measure).toFixed(3))} ${units.areaUnit}`
                      : units.length(t.measure)}
                  </td>
                </>
              )}
              <td>{t.workers ?? (t.status === "valid" ? 1 : "—")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
