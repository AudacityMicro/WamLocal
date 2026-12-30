# Wam Local 1.3.0

## Design and layout

- Split disconnected SVG or DXF profiles into separate parts and mirror parts left to right or top to bottom.
- Enable **Stained glass mode** from the File menu to assign colors to parts and sheets. Nesting groups parts on matching-color sheets and creates additional sheets as needed.
- Resize individual sheets after nesting. The preview flags parts that extend beyond the resized stock.
- Large jobs stay more responsive while editing tabs and generating sheet previews.

## Cutting and posting

- Post open contours as centerline cuts and configure custom machine bed dimensions.
- Eligible thin slots and lettering use single-kerf centerlines. Review the preview for narrow bridges between strokes.
- Stationary pierces get one additional second by default. Adjust the extra time and single-kerf setting under **Jobs → Tabs & lead-ins → Holes**.
- Fixed an export failure when the Windows app posts thin-slot toolpaths.

## Install or update

Download **Wam-Local-Setup.exe** and run it, or choose **Help → Update from GitHub** in Wam Local. Save open jobs before installing. The installer selects x64, ARM64 or x86 automatically on Windows 10 and 11. Windows may prompt before running the unsigned installer.
