# Wam Local 1.1.0

Automatic nesting now compares four engines and keeps the best validated layout. Choose **Fill one sheet** to find how many copies fit on your active sheet.

## Nesting and sheet layout

- PackingSolver, Sparrow and OR-Tools compete with the built-in SVGnest and MaxRects search on eligible rectangular stock. Results rank by copies placed, sheets used, then your layout goal. Expand the last nesting result to compare the engines.
- The engines run in parallel. Sparrow and OR-Tools can each use up to three search threads on larger jobs. The built-in search reuses geometry and matching sheet layouts to reduce repeated work.
- **Fill one sheet** appears in **Nesting options** for jobs with one included design or complete sets enabled. It increases requested quantities when needed and preserves the other sheets.
- Add or remove copies in the sheet preview, move groups, and toggle alignment snapping. With **Enforce nesting spacing** on, dragged parts stay at their last legal position when the pointer moves into an overlap or outside the allowed area.

## Posting and license

- Posted cut files use the sheet name when you assign one. Suggested filenames omit automatic date prefixes.
- Wam Local's original code and documentation are available under the BSD Zero Clause (0BSD) license.

## Install or update

Download **Wam-Local-Setup.exe** below and run it. On an installed copy, you can also choose **Help → Update from GitHub**. Save your work and close any open copies before installing. Saved jobs and presets are preserved.

One Windows 10/11 installer selects x64, ARM64 or x86 and includes the app runtime and nesting engines. The full competition runs on x64 and on ARM64 systems that can run x64 apps. The built-in search is available on all supported architectures. The installer is unsigned and Windows may prompt you before running it.
