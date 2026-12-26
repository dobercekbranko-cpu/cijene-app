// Quick tests for how names, sizes and addresses are written. No database needed:
//   node --test test/tidy.test.mjs   (Node 22.18 or newer reads the TypeScript file directly)
import { test } from "node:test";
import assert from "node:assert/strict";
import { niceSize, parseSize, tidyBrand, tidyLabel, tidyName, tidyPlace } from "../src/tidy.ts";

test("product names", () => {
  for (const [from, to, brand] of [
    ["Dukat Mlijeko trajno 2,8% 1 l s čepom_OC", "Dukat Mlijeko trajno 2,8% 1 l s čepom"],
    ["Križ.mljekara Mlijeko trajno 2,8% 1L_OC", "Križ. mljekara Mlijeko trajno 2,8% 1 l"],
    ["MLIJEKO UHT 2,8% 1L SOLE", "Mlijeko UHT 2,8% 1 l Sole", "SOLE"],
    ["ČOKOLADA S LJEŠNJACIMA 100G MILKA", "Čokolada s lješnjacima 100 g Milka", "MILKA"],
    ["JAJA M 10/1", "Jaja M 10/1"],
    ["Coca-Cola 0,500 L", "Coca-Cola 0,5 l"],
    ["Sok 1,000 L", "Sok 1 l"],
    ["Mlijeko svježe 1,75 l", "Mlijeko svježe 1,75 l"],
    ["Krema za sunčanje ZF30 200ml", "Krema za sunčanje ZF30 200 ml"],
    ["KREMA NIVEA SUN ZF30", "Krema Nivea sun ZF30"],
    ["JUHA FINI MINI KOKOŠJI NOODLES 75 g PODRAVKA", "Juha Fini Mini kokošji noodles 75 g Podravka", "FINI MINI"],
    ["PAPIR TOALETNI PERFEX KAMILICA 3-sloj 8+2", "Papir toaletni Perfex kamilica 3-sloj 8+2"],
    ["Krumpir rinf", "Krumpir"],
    ["KRUMPIR RFZ KG", "Krumpir"],
    ["Paprika babura rfs", "Paprika babura"],
    ["JAJA S VEZICAMA - SET 6 kom", "Jaja s vezicama - set 6 kom"],
    ["ADVENT.KALEN.BONNE MAMAN 675G", "Advent. kalen. Bonne Maman 675 g", "BONNE MAMAN"],
    ["MLIJEKO UHT 2,8% S BUDGET 1L", "Mlijeko UHT 2,8% S Budget 1 l", "S-BUDGET"],
    ["MLIJEKO UHT K PLUS 1L", "Mlijeko UHT K Plus 1 l", "K PLUS"],
    ["KRUH KORNAT PAK.600G", "Kruh kornat pak. 600 g"],
    ["Kruh fit 420g PAK", "Kruh fit 420 g"],
    ["Milka Čokolada Alpine190G", "Milka Čokolada Alpine 190 g"],
    ["Mlijeko 2.8% 1l", "Mlijeko 2,8% 1 l"],
    ["Vegeta 250 g", "Vegeta 250 g"],
    ["7UP 1,5L", "7UP 1,5 l"],
    ["PVC FOLIJA 30M", "PVC folija 30M"],
    ["Brašno T-550 glatko 1kg", "Brašno T-550 glatko 1 kg"],
  ]) assert.equal(tidyName(from, brand), to);
  assert.equal(tidyName(null), null);
  assert.equal(tidyName("_OC"), "_OC"); // nothing left: keep what the shop wrote
});

test("brands and places", () => {
  assert.equal(tidyBrand("DUKAT"), "Dukat");
  assert.equal(tidyBrand("KTC"), "KTC");
  assert.equal(tidyBrand("K PLUS"), "K Plus");
  assert.equal(tidyBrand("S-BUDGET"), "S-Budget");
  assert.equal(tidyBrand("`Z bregov"), "Z bregov");
  assert.equal(tidyBrand("Dr. Oetker"), "Dr. Oetker");
  assert.equal(tidyBrand("Kandit d.d."), "Kandit d.d.");
  assert.equal(tidyBrand("LUNETA d.o.o."), "Luneta d.o.o.");
  assert.equal(tidyBrand("ŽITO D.D."), "Žito D.D.");
  assert.equal(tidyBrand("Skladište"), null);
  assert.equal(tidyBrand("Povrće"), null);
  assert.equal(tidyBrand(" "), null);
  assert.equal(tidyBrand("#"), null);
  assert.equal(tidyBrand("7UP"), "7UP");
  assert.equal(tidyPlace("KRK"), "Krk");
  assert.equal(tidyPlace("ILICA 201"), "Ilica 201");
  assert.equal(tidyPlace("ŽITNA ULICA BB"), "Žitna Ulica bb");
  assert.equal(tidyPlace("TRG IVANA PAVLA II 3A"), "Trg Ivana Pavla II 3A");
  assert.equal(tidyPlace("Ulica grada Vukovara 70"), "Ulica grada Vukovara 70");
});

test("sizes", () => {
  assert.deepEqual(niceSize(1000, "ml"), { quantity: "1", unit: "l" });
  assert.deepEqual(niceSize(1500, "ml"), { quantity: "1.5", unit: "l" });
  assert.deepEqual(niceSize(250, "g"), { quantity: "250", unit: "g" });
  assert.deepEqual(niceSize(1, "kom"), { quantity: null, unit: null });
  assert.deepEqual(parseSize("1,000 L", "L"), { quantity: "1", unit: "l" });
  assert.deepEqual(parseSize("1 l (1 L)", null), { quantity: "1", unit: "l" });
  assert.deepEqual(parseSize("1.000", "g"), { quantity: "1", unit: "kg" });
  assert.deepEqual(parseSize("0.5", "KG"), { quantity: "500", unit: "g" });
  assert.deepEqual(parseSize(null, "KOM"), { quantity: null, unit: null });
  assert.deepEqual(parseSize("10", "kom"), { quantity: "10", unit: "kom" });
});

test("labels of similar products", () => {
  assert.equal(tidyLabel("mlijeko uht 2.8% 1000 ml", "Mlijeko trajno"), "Mlijeko UHT 2,8%, 1 l");
  assert.equal(tidyLabel("cokolada mlijecna 100 g", "Milka čokolada mliječna 100g"), "Čokolada mliječna, 100 g");
  assert.equal(tidyLabel("banane po kg"), "Banane, po kg");
  assert.equal(tidyLabel("sapun 1 kom"), "Sapun");
});
