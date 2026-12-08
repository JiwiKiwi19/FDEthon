"""Generates synthetic data for the LUMEN mock FDEthon. Run once: python3 make_data.py"""
import csv, random, datetime as dt
from pathlib import Path

random.seed(7)
OUT = Path(__file__).parent / "data"
OUT.mkdir(exist_ok=True)

products = [
    # sku, name, category, price_krw, size_chart_note
    ("LM-101", "Oversized Wool Coat", "outer", 289000, "standard"),
    ("LM-102", "Cropped Denim Jacket", "outer", 129000, "standard"),
    ("LM-201", "Slim Rib Knit", "top", 59000, "runs_small"),      # hidden problem
    ("LM-202", "Basic Cotton Tee", "top", 25000, "standard"),
    ("LM-203", "Linen Shirt", "top", 69000, "standard"),
    ("LM-301", "Wide Slacks", "bottom", 79000, "standard"),
    ("LM-302", "High-rise Straight Jeans", "bottom", 89000, "runs_small"),  # hidden problem
    ("LM-303", "Pleated Midi Skirt", "bottom", 72000, "standard"),
    ("LM-401", "Leather Ankle Boots", "shoes", 159000, "runs_small"),  # hidden problem
    ("LM-402", "Canvas Sneakers", "shoes", 65000, "standard"),
]
with open(OUT / "products.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["sku", "name", "category", "price_krw"])
    for sku, name, cat, price, _ in products:
        w.writerow([sku, name, cat, price])

size_reasons = [
    "too small, had to return", "사이즈가 너무 작아요", "runs small, ordered my usual size",
    "허리가 꽉 껴요", "tight in the shoulders", "발볼이 좁아서 아파요", "size chart is wrong",
    "한 치수 크게 주문할걸", "fit is way off compared to the chart",
]
other_reasons = [
    "color looks different from the photos", "색상이 사진이랑 달라요", "changed my mind",
    "arrived late, don't need it anymore", "배송이 너무 늦었어요", "fabric feels cheap",
    "found a stain on the sleeve", "단순 변심", "got a duplicate by mistake", "too big",
]

start = dt.datetime(2026, 10, 1)
orders, returns = [], []
oid = 10000
for _ in range(600):
    oid += 1
    sku, name, cat, price, note = random.choice(products)
    when = start + dt.timedelta(minutes=random.randint(0, 60 * 24 * 45))
    size = random.choice(["S", "M", "L"]) if cat != "shoes" else random.choice(["240", "250", "260", "270"])
    orders.append([oid, when.strftime("%Y-%m-%d %H:%M"), sku, size, price])
    p_return = 0.42 if note == "runs_small" else 0.09
    if random.random() < p_return:
        reason = random.choice(size_reasons) if (note == "runs_small" and random.random() < 0.85) else random.choice(other_reasons)
        rwhen = when + dt.timedelta(days=random.randint(2, 9))
        returns.append([f"R{oid}", oid, rwhen.strftime("%Y-%m-%d %H:%M"), reason,
                        random.choice(["pending", "pending", "approved", "approved", "refunded"])])

with open(OUT / "orders.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["order_id", "ordered_at", "sku", "size", "price_krw"]); w.writerows(orders)
with open(OUT / "returns.csv", "w", newline="") as f:
    w = csv.writer(f); w.writerow(["return_id", "order_id", "requested_at", "customer_reason", "status"]); w.writerows(returns)

print(f"{len(orders)} orders, {len(returns)} returns ({len(returns)/len(orders):.0%})")
