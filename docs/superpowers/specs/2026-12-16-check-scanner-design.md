# Check scanner (1.0 change #8)

## Why

In a shop the owner scans product after product to see whether it fits their macros (does this protein bar have
enough protein, and not too many calories?). Today that means a calculator, or adding each product as a food with
its real weight. They want "how many calories is this", for many products in quick succession, with the package
weight filled in when known and editable when it's wrong or missing.

## Approaches considered

- **A. A dedicated Check scanner (picked).** The camera stays on; each scan adds a card with weight, nutrition and
  what it leaves of today's targets. Nothing is saved unless asked.
- B. Reuse the add flow (scan → Amount → back). Slower per product, camera restarts, easy to log by mistake.
- C. A plus sorting the list. More than needed for comparing a few products.

The owner picked A: a button on the Diary; "what's left of today's targets" is a must, protein per 100 kcal a bonus;
a list kept until cleared, with single items removable. Mockup approved.

## What gets built

**Diary:** a round outlined scan button above the yellow **+**, opening **Check**.

**Check** (a full sheet, Close top left):
- The camera on top keeps scanning; the same barcode is ignored for a few seconds after a scan so one product isn't
  added many times. Below it, "type the barcode digits" for when the camera can't read one.
- **Scanned (n)** list with **Clear all**. Newest on top and open; older cards fold to one line
  (`200 kcal · 50 g` … `P 2.6 · 5.3 g / 100 kcal`) and open on tap. Scanning a product already in the list moves it
  to the top instead of adding it again. **×** removes a card.
- An open card: name and brand; a weight box (g/ml) with "package weight" when it came from the product, or
  highlighted with "no package weight, type it"; kcal in large text; P/C/F; a badge "x g protein / 100 kcal";
  "After this: **N kcal** left · **N g** protein to go", red when over ("N kcal over"); **Add to diary**.
- Without a weight: values per 100 g, and "Enter the weight to see what it leaves you."
- Not in Open Food Facts: a card with the barcode and that note. Lookup failed (no signal): a card with
  "No connection" and **Retry**.

**Weight:** from Open Food Facts' package quantity: "60 g" → 60, "1 kg" → 1000, "0,5 l" → 500, "330 ml" → 330;
a multipack "4 x 25 g" → 25 (one piece). A saved food found by its barcode uses its serving size, if any.

**Left of today's targets:** today's kcal and protein targets minus today's diary totals minus this card. Without
targets set up, the line is left out.

**Add to diary:** a bottom dialog picks the slot (default: the one for the current time); the product is saved as
a food if it isn't one yet (as when adding from a scan) and logged with the card's weight. The card stays.

**Kept until cleared:** the list lives on this device (local storage), so leaving the app doesn't lose it.

## Calls I made (correct me)

- The list isn't synced to other devices; it's a shopping-trip scratchpad.
- Products added to the diary from Check get the suggested ingredient tags without the confirm step the Amount
  screen shows.
- The camera stops when the app goes to the background (as today); tap Start camera to continue.
