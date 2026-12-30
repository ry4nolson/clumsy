For takeoffs and checking drawings: set the drawing's scale once, then measure walls, runs, and rooms right on the page.

## Set the scale

Pages > Set Scale… tells Clumsy what one inch on the page means in real life. Pick a scale from the list:

- **Architectural**, from 1/16" = 1'-0" to 3" = 1'-0".
- **Engineering**, from 1" = 10' to 1" = 100'.
- **Metric**, from 1:1 to 1:1000.
- **Custom**, where you type both sides yourself, like `1/4"` = `1'` or `10 mm` = `1 m`.

Choose the units and precision measurements should show: feet and inches to the nearest 1/16", 1/8", 1/4", 1/2", or 1", or decimal feet, inches, meters, or millimeters. The preview shows what one inch (or ten millimeters) on the page works out to.

The scale applies to the current page, the selected pages, or every page. Each page keeps its own, so a set with details at different scales works. Remove Scale goes back to full size. Setting a scale can be undone like any other page change.

> Measurements you've already made keep the scale they were made at. Change the scale and the next measurements use the new one.

## Scale from a dimension you know

Drawings that were shrunk or stretched when they were printed to PDF don't match the scale written on them. Calibrate from a dimension instead:

1. In Set Scale, click **Measure a Known Length…**.
2. Click both ends of a dimension you know, such as a wall marked 25'-0". Hold [[⇧]] to keep the line straight. [[Esc]] goes back without measuring.
3. Type its real length (`25'`, `25' 6"`, `7.62 m`) and click Apply.

## Measure

The Measure button in the toolbar has six tools. Click it for the one you used last, or the arrow beside it to pick another. They're in the Tools menu too.

| Tool | How |
| --- | --- |
| **Length** | Drag from one end to the other, or click both ends |
| **Path** | Click each point along the way. Double-click the last point or press [[Return]] to finish |
| **Area** | Click each corner. Click the first corner again, double-click, or press [[Return]] to close it |
| **Angle** | Click the end of one arm, then the corner, then the end of the other arm |
| **Volume** | Set the depth in the options menu, then click each corner like an area |
| **Dynamic Fill** | Click once inside a room and Clumsy finds its edge for you |

While you draw, the reading follows the pointer. [[Delete]] takes back the last point, [[Esc]] cancels, and holding [[⇧]] keeps each segment straight or at 45°.

On a phone or tablet, each point lands where you lift your finger, so touch down, slide to the exact spot, and let go. Two fingers still scroll and zoom between points. A bar at the bottom has **Done**, **Undo point**, and **Cancel**, and tapping near the first corner closes an area.

If the page has no scale yet, Clumsy asks once whether to set it first or measure at full size. A wrong number on a drawing is worse than a question.

The options menu has the measurement color, **Fill** for areas and volumes, **Thickness**, and **Opacity**, plus Set Scale….

## Dynamic Fill

Dynamic Fill makes an area from one click. Choose it in the Measure menu, then click an empty spot inside a room. Clumsy follows the lines around it and gives you an ordinary Area with a point at each corner, selected and ready to adjust.

- It works on anything closed off by lines: rooms, slabs, pads, planters.
- Small breaks in the linework (up to about 1/24 of an inch on the page) are bridged. A doorway drawn open is bigger than that, so the fill carries on into the next room. Delete the points you don't want with [[⌥]]-click, or use Area for that room.
- Columns and fixtures inside the room are ignored, so the area is the whole room.
- Markup already on the page, including earlier fills, doesn't block it. Hidden layers don't either, so hide a furniture or hatch layer that's in the way.
- A space that wraps all the way around something big, like a corridor around a core, isn't filled, because an area can't have a hole in it. Use Area for each part.
- A click on a line or on text, or in a space that isn't closed, tells you why nothing was filled.

The first fill on a big sheet takes a moment while Clumsy reads the page. The ones after it on the same page are quick.

## Volumes

A volume is an area multiplied by a depth, for slabs, footings, trenches, and fill. Choose **Volume** in the Measure menu and a **Depth** field appears in the same menu:

- Type the depth as a length: `4"`, `1' 6"`, `0.5 ft`, or `150 mm`. A plain number is inches.
- Pick **cu yd** or **cu ft** beside it. A drawing whose scale is in meters or millimeters always reads in m³.

Every volume you draw after that uses that depth. To correct one, select it and change the depth in the Measure menu; only that volume changes.

For different pours on one drawing, save a tool for each: open the Measure menu with Volume chosen, set the depth, and choose **Save as Tool…**. A "4 in. slab" tool and a "Footing" tool each keep their own depth and get their own total. See [The Tool Chest](/guides/tool-chest).

## Angles

An angle reads the corner between two lines, from 0° to 180°, to a tenth of a degree. It doesn't need a scale. Drag any of its three points to adjust it.

## Adjust a measurement

Click a measurement to select it, then:

| Do this | With this |
| --- | --- |
| Move a point | Drag its handle |
| Add a point to a path, area, or volume | [[⌥]]-click a segment |
| Remove a point | [[⌥]]-click its handle |
| Move the whole thing | Drag it |
| Delete it | [[Delete]] |

The reading updates as you go, and every change can be undone.

## Totals and export

Picking a Measure tool opens the Markups tab in the sidebar, which lists every measurement with the others. Measurements are grouped by subject with a total for each group, and the top of the tab shows the total length, total area, and total volume of everything showing. Angles are listed but not totaled. Click one to go to it.

**Copy** and **Export CSV…** send the list to a spreadsheet, with the page, type, reading, a plain number with its unit, the scale, and the color. **Copy Summary** gives one row per subject with its total length, area, and volume. See [The Markups list](/guides/markups) for filters, counts, and review status.

## Saving

Measurements save as standard PDF measurements, so other PDF apps show them with the same readings, and measurements from other apps open in Clumsy ready to adjust. A comment on a measurement stays when you move or change it; only the reading updates.

> Polylengths that show a value on every segment, which some estimating apps make, can't be changed in Clumsy. They're still listed and totaled.
