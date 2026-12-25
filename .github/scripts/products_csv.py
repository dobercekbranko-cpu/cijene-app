"""Write every chain's product list of one archive day as DIR/<chain>.csv (no prices).

  python .github/scripts/products_csv.py 2026-12-23 DIR konzum,spar,...
"""
import csv
import os
import sys
import zipfile

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
import import_cijene as ic  # noqa: E402

date, dest, chains = sys.argv[1], sys.argv[2], ic.split_list(sys.argv[3])
os.makedirs(dest, exist_ok=True)
remote = ic.RemoteFile(ic.URL_TEMPLATE.format(date=date))
zf = zipfile.ZipFile(remote)
fields = ["barcode", "name", "brand", "category", "unit", "quantity"]
for chain, parts in sorted(ic.find_files(zf).items()):
    if "products" not in parts or not ic.chain_wanted(chain, chains):
        continue
    rows, mapping = ic.read_csv(zf, parts["products"]), None
    n = 0
    with open(os.path.join(dest, chain + ".csv"), "w", encoding="utf-8", newline="") as f:
        out = csv.writer(f)
        out.writerow(fields)
        for row in rows:
            if mapping is None:
                mapping = ic.map_columns("products", row.keys())[0]
            get = lambda k: ic.get(row, mapping, k) or ""  # noqa: E731
            out.writerow([ic.real_ean(get("ean")) or "", get("name"), get("brand"), get("category"), get("unit"), get("quantity")])
            n += 1
    print(chain, n)
print(f"{remote.fetched / 1e6:.0f} MB read")
