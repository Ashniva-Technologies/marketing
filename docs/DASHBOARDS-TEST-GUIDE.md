# Dashboards testing guide (Data Studio jaise features)

Har line mein: feature, kaise test karein, aur kya dikhna chahiye. Test ho jaaye to ☐ ko ✅ kar do.

## 0. Pehle setup

1. Apne purane `pnpm dev` / API process band karo. Port 4100 par purana code chal raha ho to naye features nahi dikhenge.
2. Project folder mein:

```bash
pnpm db:deploy
```

```bash
pnpm dev
```

3. Browser mein `http://localhost:3100` kholo (Chrome best hai). Login ke liye demo account `packages/core/scripts/seed.ts` mein likha hai.
4. Worker bhi chalna chahiye (`pnpm dev` chalata hai). Schedule, alerts aur daily refresh usi se hote hain.
5. SMTP set nahi hai to email bheje nahi jaate, unka text API/worker ke terminal mein print hota hai.

### Test data

Neeche wala text `test.csv` naam se save karo. Date aaj ke aas-paas ki kar lena.

```csv
Date,Country,Product,Sales,Orders,Returns
2026-12-01,India,Shoes,900,30,2
2026-12-02,US,Shoes,500,12,1
2026-12-03,UAE,Bags,300,9,0
2026-12-04,uk,Bags,200,5,1
2026-12-05,Australia,Shoes,80,2,0
2026-12-06,Jaipur,Bags,50,1,0
```

Dashboards page → **Your own data** → naam `Test sales` → **Upload CSV**.
Chart mein source **Uploaded data** chuno: Category = Country, Sub-category = Product, Value 1/2/3 = Sales/Orders/Returns.

## 1. Data sources

| ☐ | Feature | Kaise test karein | Kya dikhna chahiye |
|---|---|---|---|
| ☐ | App ka apna data | Chart mein source: Ad performance, Leads, Calls, Website… | Numbers aayein. Jis source ka data nahi, wo khali |
| ☐ | CSV upload | Upar wala `test.csv` | "6 rows added" |
| ☐ | Google Sheet | Sheet ko "Anyone with the link → Viewer" karo, link paste, **Add sheet** | Rows aayein; refresh button se badlav aaye |
| ☐ | Web link (CSV/JSON) | **Or connect → Web address** mein koi public https CSV/JSON | Rows aayein. `http://` ya private address par error |
| ☐ | PostgreSQL / MySQL | Internet par chalne wale database ka address + SELECT query | Rows aayein. `localhost` par "That address is private" |
| ☐ | BigQuery | Settings → Exports mein Google BigQuery sign-in, phir project id + query | Rows aayein |
| ☐ | YouTube | Channel `@handle` + apni YouTube Data API key | Videos ke views, likes, comments |

Connections sirf Owner/Admin ko dikhte hain.

## 2. Charts

Dashboards → **Blank** → editor ke **Add** tab se widget chuno → right side mein set karo.

| ☐ | Widget | Test setting | Kya dikhna chahiye |
|---|---|---|---|
| ☐ | Scorecard | Value 1 | Total 2030 (test data se) |
| ☐ | Time series | Group by date: Day | Har din ka point |
| ☐ | Bar chart | Group by Category | Har country ka bar |
| ☐ | Stacked bars | Category, Break down by Sub-category | Ek bar mein do rang |
| ☐ | Pie / donut | Group by Sub-category | Shoes vs Bags |
| ☐ | Table | Category + 3 numbers | Rows, page size badlo |
| ☐ | Pivot table | Category × Sub-category | Heatmap rang |
| ☐ | Combo chart | Value 1 aur Value 2 | Bar + line |
| ☐ | Scatter / bubble | 2 numbers, group by Category | Points |
| ☐ | Gauge | Maximum 3000 | Meter |
| ☐ | Bullet | Target 2500 | Patti aur target |
| ☐ | Funnel | Source Leads | Stage-wise girawat |
| ☐ | Treemap | Category | Bade-chhote dabbe |
| ☐ | Sankey | From Category, To Sub-category | Flow lines |
| ☐ | Waterfall | Category | Hisse milkar total |
| ☐ | Box plot | Category + date | Har group ka failaav |
| ☐ | Candlestick | 4 numbers wala source (Ad performance) + date | Candles |
| ☐ | Timeline | Category + Date | Kaun kab active tha |
| ☐ | World map | Group by Category | India, US, UK, UAE, Australia shade; "Not on the map: Jaipur" |
| ☐ | Custom visual | Default `/visuals/example.html` | Simple bars (Chrome mein test karo) |
| ☐ | Text, Image, Shape, Divider, Button, Embed | Add karke set karo | Jaisa set kiya waisa |

### Chart options

| ☐ | Option | Test | Kya dikhna chahiye |
|---|---|---|---|
| ☐ | Conditional colour | Table mein rule: above 400 → green | Wo cell green |
| ☐ | Target line | Bar chart mein line 400 | Line dikhe |
| ☐ | Running total / Zoom / Show values | Time series par switch on | Turant badlav |
| ☐ | Viewers can pick metrics | On karke viewer kholo | Number chunne ka option |
| ☐ | Compare with previous period | Scorecard par on | % badlav |
| ☐ | Sort, Show at most | Bar chart | Order aur ginti badle |

## 3. Filters aur interaction

| ☐ | Feature | Test | Kya dikhna chahiye |
|---|---|---|---|
| ☐ | Date range | Viewer mein upar date badlo | Sab charts badlein |
| ☐ | List of values | Editor: More controls → Add → field Category | Dropdown se filter |
| ☐ | Search box | Control add karo, "Ind" likho, Enter | Sirf India |
| ☐ | Slider | Value 1 par | Chhoti rows gayab |
| ☐ | Change the grouping | Control add karo | Country ↔ Product badle |
| ☐ | Parameters | Parameter `goal`, formula mein `{p_goal}` | Viewer value badle to number badle |
| ☐ | Cross-filtering | Viewer mein bar par click | Baaki charts filter |
| ☐ | Drill down | Widget mein "Click to drill into" = Sub-category | Click par andar, Back se wapas |

Cross-filter aur drill sirf logged-in team ke liye hain, public link par nahi.

## 4. Formulas aur blending

| ☐ | Feature | Test | Kya dikhna chahiye |
|---|---|---|---|
| ☐ | Calculated field | Data tab: `{value1} / {value2}` | Average order value |
| ☐ | IF formula | `if({value1} > 400, 1, 0)` | 1 ya 0 |
| ☐ | Custom grouping | Groupings → Buckets: "India" → "Home", baaki "Abroad" | Do groups |
| ☐ | Text formula | Groupings → A text or date formula: `concat(upper({category}), " - ", {subcategory})` | `INDIA - Shoes` |
| ☐ | Date formula | `monthname({date})` ya `dayname({date})` | Month/din ke group |
| ☐ | Blend | Source Leads, group by platform → Add numbers from another source → Calls | Dono ke numbers ek chart mein |

## 5. Design aur editor

| ☐ | Feature | Test |
|---|---|---|
| ☐ | Drag aur resize | Widget kheecho; arrow keys, Shift+arrows |
| ☐ | Undo, copy, delete | Cmd+Z, Cmd+C/V/D, Delete |
| ☐ | Multiple pages | Add, rename, reorder, duplicate |
| ☐ | Theme | Dashboard settings → Chart colours |
| ☐ | Templates | Template se banao; **Save as template** |
| ☐ | Version history | Publish do baar, **History** se purana restore |

## 6. Share aur team

| ☐ | Feature | Test | Kya dikhna chahiye |
|---|---|---|---|
| ☐ | Publish | Bina publish viewer dekho, phir **Publish** | Viewer ko sirf published |
| ☐ | Public link | **Share** → password + expiry | Incognito mein password maange; Turn off ke baad band |
| ☐ | Invite by email | Share → Invite by email mein apna doosra email | Incognito mein email → 6-digit code → khule. Doosre email ko code nahi |
| ☐ | Embed | Agency plan, allowed site likho | Sirf us site par chale |
| ☐ | Client portal | "Show in the client portal" on, client login se dekho | Dashboard dikhe |
| ☐ | Schedule email | **Schedule** → **Send now** | PDF email mein (CSV bhi on karke) |
| ☐ | PDF / CSV / PNG | Viewer ka PDF button, widget ka `...` menu | File download |
| ☐ | Live editing | Ek dashboard do browsers mein, do alag users, edit karo | "Also editing: naam", badlav kuch seconds mein aaye |
| ☐ | Comments | **Comments** mein likho | Doosre member ko dikhe |
| ☐ | Alerts | **Alerts** → chart, above 100 | Ek ghante ke andar notification (worker chahiye) |
| ☐ | Access | **Access** mein sirf khud ko chuno | Analyst/Manager ko dashboard na dikhe |
| ☐ | Folder | **Folder** button | List mein folder ke andar |
| ☐ | Archive | Delete karo, phir Archived se restore | Wapas aaye, purane links band rahein |
| ☐ | Build with AI / Ask | Box mein likho ya **Ask** | Draft dashboard / jawab (AI tokens aur AI setup chahiye) |

## 7. Jo abhi nahi hai (test mat karo)

- Google Maps
- Map par city/state level
- Live editing mein doosre ka cursor
- OAuth ya custom header wale connectors

## Bug mile to

Likho: kaunsa feature, kya kiya, kya dikha, aur screenshot. Terminal mein error ho to wo bhi.
