# Wam Local 1.2.0

## Nesting

- Automatic nesting compares Scanline, Beam and Skyline alongside the existing methods on eligible jobs. Scanline tries contour gaps and staggered rows, Beam explores multiple placement sequences, and Skyline packs clearance boxes.
- Nesting balances workers across available logical processors. The progress bar shows the methods checked or time used, and **Stop and keep best** keeps a validated layout when one is available.
- **Last nest** lists the specific methods that produced each layout, including ties and worker allocations.

## Cut setup and order

- **Jobs → Cut order** offers directional sweeps, horizontal and vertical zigzags, inside-to-outside and outside-to-inside sequencing, and part priorities. **Pick cuts** lets you choose individual contours on each sheet.
- **Show cut order** numbers pierces in the sheet preview. The simulator and posted G-code use the same sequence.
- Set tab width, count, area limits, lead-in length and shape, and lead overlap separately for holes and outer perimeters. New jobs default to a minimum hole area of **4 in²** for automatic tabs. Manual tabs remain available on smaller holes.
- Retaining tabs stay on the intended feature when a part is rotated on a sheet.

## Install or update

Download **Wam-Local-Setup.exe** and run it, or choose **Help → Update from GitHub** in Wam Local. Save open jobs before installing. The installer selects x64, ARM64 or x86 automatically on Windows 10 and 11. Windows may prompt before running the unsigned installer.
