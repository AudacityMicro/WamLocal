const reserved =
  /^(CON|PRN|AUX|NUL|CONIN\$|CONOUT\$|COM[1-9\u00b9\u00b2\u00b3]|LPT[1-9\u00b9\u00b2\u00b3])(?:\.|$)/i;
export function safeFileStem(value: string) {
  let stem = value
    .normalize("NFC")
    .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g, "_")
    .replace(/\./g, "_")
    .replace(/\s+/g, " ")
    .trim();
  if (!stem) stem = "Job";
  if (reserved.test(stem)) stem = "Job - " + stem;
  let result = "",
    bytes = 0;
  for (const char of stem) {
    const size = new TextEncoder().encode(char).length;
    if (bytes + size > 160) break;
    result += char;
    bytes += size;
  }
  return result.trimEnd();
}
// Automatic job titles retain their date in the workspace, not in filenames.
function withoutJobDate(value: string) {
  return value.replace(/^\d{4}-\d{2}-\d{2}\s*·\s*/, "");
}
export function jobFilename(value: string, omitJobDate = false) {
  const stem = value.replace(/\.wam$/i, "");
  return safeFileStem(omitJobDate ? withoutJobDate(stem) : stem) + ".wam";
}
export function downloadFilename(value: string) {
  const match = value.match(/\.([a-z0-9]+)$/i);
  return (
    safeFileStem(match ? value.slice(0, -match[0].length) : value) +
    (match ? "." + match[1] : "")
  );
}
export function cutFilename(
  jobName: string,
  sheetIndex: number,
  sheetCount: number,
) {
  const stem = safeFileStem(withoutJobDate(jobName.replace(/\.gcode$/i, "")));
  return `${stem}${sheetCount > 1 ? ` - Sheet ${sheetIndex}` : ""}.gcode`;
}
/** Allocate across the entire job so Post sheet and Post all agree. */
export function sheetCutFilenames(
  jobName: string,
  sheets: readonly { name: string }[],
) {
  const names = sheets.map((sheet, index) =>
    sheet.name.trim() && !/^Sheet\s+\d+$/i.test(sheet.name.trim())
      ? cutFilename(sheet.name, 1, 1)
      : cutFilename(jobName, index + 1, sheets.length),
  );
  const reservedNames = new Set(names.map((name) => name.toLowerCase()));
  const used = new Set<string>();
  return names.map((name) => {
    let unique = name;
    let suffix = 2;
    while (
      used.has(unique.toLowerCase()) ||
      (unique !== name && reservedNames.has(unique.toLowerCase()))
    ) {
      unique = `${name.slice(0, -6)} - ${suffix++}.gcode`;
    }
    used.add(unique.toLowerCase());
    return unique;
  });
}
export function validCutFilename(name: string) {
  if (
    new TextEncoder().encode(name).length > 240 ||
    /[<>:"/\\|?*\x00-\x1f\x7f]/.test(name) ||
    !/^.+\.gcode$/i.test(name)
  )
    return false;
  const stem = name.slice(0, -6);
  return (
    !!stem.trim() &&
    !stem.includes(".") &&
    !stem.startsWith(".") &&
    !/[. ]$/.test(stem) &&
    !reserved.test(stem)
  );
}
