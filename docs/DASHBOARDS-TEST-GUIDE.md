# Dashboards testing guide (features like Data Studio)

Each line has: the feature, how to test it, and what you should see. After testing, change ☐ to ✅.

## 0. Setup first

1. Stop your old `pnpm dev` / API processes. If old code is running on port 4100, the new features will not show.
2. In the project folder:

```bash
pnpm db:deploy
```

```bash
pnpm dev
```

3. Open `http://localhost:3100` in the browser (Chrome is best). The demo account for login is written in `packages/core/scripts/seed.ts`.
4. The worker should also be running (`pnpm dev` runs it). Schedules, alerts and the daily refresh happen through it.
5. If SMTP is not set, emails are not sent; their text is printed in the API/worker terminal.

### Test data

Save the text below as `test.csv`. Change the dates to be around today.

```csv
Date,Country,Product,Sales,Orders,Returns
2026-12-01,India,Shoes,900,30,2
2026-12-02,US,Shoes,500,12,1
2026-12-03,UAE,Bags,300,9,0
2026-12-04,uk,Bags,200,5,1
2026-12-05,Australia,Shoes,80,2,0
2026-12-06,Jaipur,Bags,50,1,0
```

Dashboards page → **Your own data** → name `Test sales` → **Upload CSV**.
In the chart choose the source **Uploaded data**: Category = Country, Sub-category = Product, Value 1/2/3 = Sales/Orders/Returns.

## 1. Data sources

| ☐ | Feature | How to test | What you should see |
|---|---|---|---|
| ☐ | The app's own data | Chart source: Ad performance, Leads, Calls, Website… | Numbers show. A source with no data stays empty |
| ☐ | CSV upload | The `test.csv` above | "6 rows added" |
| ☐ | Google Sheet | Set the sheet to "Anyone with the link → Viewer", paste the link, **Add sheet** | Rows show; changes arrive with the refresh button |
| ☐ | Web link (CSV/JSON) | Any public https CSV/JSON in **Or connect → Web address** | Rows show. An error for `http://` or a private address |
| ☐ | PostgreSQL / MySQL | Address of a database that runs on the internet + SELECT query | Rows show. "That address is private" for `localhost` |
| ☐ | BigQuery | Google BigQuery sign-in in Settings → Exports, then project id + query | Rows show |
| ☐ | YouTube | Channel `@handle` + your YouTube Data API key | Views, likes, comments of the videos |

Only Owner/Admin can see connections.

## 2. Charts

Dashboards → **Blank** → choose a widget from the editor's **Add** tab → set it up on the right side.

| ☐ | Widget | Test setting | What you should see |
|---|---|---|---|
| ☐ | Scorecard | Value 1 | Total 2030 (from the test data) |
| ☐ | Time series | Group by date: Day | A point for every day |
| ☐ | Bar chart | Group by Category | A bar for every country |
| ☐ | Stacked bars | Category, Break down by Sub-category | Two colours in one bar |
| ☐ | Pie / donut | Group by Sub-category | Shoes vs Bags |
| ☐ | Table | Category + 3 numbers | Rows, change the page size |
| ☐ | Pivot table | Category × Sub-category | Heatmap colours |
| ☐ | Combo chart | Value 1 and Value 2 | Bar + line |
| ☐ | Scatter / bubble | 2 numbers, group by Category | Points |
| ☐ | Gauge | Maximum 3000 | Meter |
| ☐ | Bullet | Target 2500 | Bar and target |
| ☐ | Funnel | Source Leads | Drop at each stage |
| ☐ | Treemap | Category | Big and small boxes |
| ☐ | Sankey | From Category, To Sub-category | Flow lines |
| ☐ | Waterfall | Category | Parts adding up to a total |
| ☐ | Box plot | Category + date | Spread of each group |
| ☐ | Candlestick | A source with 4 numbers (Ad performance) + date | Candles |
| ☐ | Timeline | Category + Date | Who was active when |
| ☐ | World map | Group by Category | India, US, UK, UAE, Australia shaded; "Not on the map: Jaipur" |
| ☐ | Custom visual | Default `/visuals/example.html` | Simple bars (test in Chrome) |
| ☐ | Text, Image, Shape, Divider, Button, Embed | Add it and set it up | Shows the way you set it |

### Chart options

| ☐ | Option | Test | What you should see |
|---|---|---|---|
| ☐ | Conditional colour | Rule in a table: above 400 → green | That cell is green |
| ☐ | Target line | Line at 400 in a bar chart | The line shows |
| ☐ | Running total / Zoom / Show values | Turn the switch on for a time series | Changes right away |
| ☐ | Viewers can pick metrics | Turn it on and open the viewer | An option to choose the number |
| ☐ | Compare with previous period | Turn it on for a scorecard | % change |
| ☐ | Sort, Show at most | Bar chart | The order and count change |

## 3. Filters and interaction

| ☐ | Feature | Test | What you should see |
|---|---|---|---|
| ☐ | Date range | Change the date at the top in the viewer | All charts change |
| ☐ | List of values | Editor: More controls → Add → field Category | Filter from a dropdown |
| ☐ | Search box | Add the control, type "Ind", Enter | India only |
| ☐ | Slider | On Value 1 | Small rows disappear |
| ☐ | Change the grouping | Add the control | Switches Country ↔ Product |
| ☐ | Parameters | Parameter `goal`, `{p_goal}` in a formula | The number changes when the viewer changes the value |
| ☐ | Cross-filtering | Click a bar in the viewer | The other charts are filtered |
| ☐ | Drill down | On the widget set "Click to drill into" = Sub-category | Click to go in, Back to return |

Cross-filter and drill are only for the logged-in team, not on a public link.

## 4. Formulas and blending

| ☐ | Feature | Test | What you should see |
|---|---|---|---|
| ☐ | Calculated field | Data tab: `{value1} / {value2}` | Average order value |
| ☐ | IF formula | `if({value1} > 400, 1, 0)` | 1 or 0 |
| ☐ | Custom grouping | Groupings → Buckets: "India" → "Home", the rest "Abroad" | Two groups |
| ☐ | Text formula | Groupings → A text or date formula: `concat(upper({category}), " - ", {subcategory})` | `INDIA - Shoes` |
| ☐ | Date formula | `monthname({date})` or `dayname({date})` | Groups by month/day |
| ☐ | Blend | Source Leads, group by platform → Add numbers from another source → Calls | Numbers of both in one chart |

## 5. Design and editor

| ☐ | Feature | Test |
|---|---|---|
| ☐ | Drag and resize | Drag a widget; arrow keys, Shift+arrows |
| ☐ | Undo, copy, delete | Cmd+Z, Cmd+C/V/D, Delete |
| ☐ | Multiple pages | Add, rename, reorder, duplicate |
| ☐ | Theme | Dashboard settings → Chart colours |
| ☐ | Templates | Create from a template; **Save as template** |
| ☐ | Version history | Publish twice, restore the old one from **History** |

## 6. Share and team

| ☐ | Feature | Test | What you should see |
|---|---|---|---|
| ☐ | Publish | Check the viewer without publishing, then **Publish** | The viewer sees only what is published |
| ☐ | Public link | **Share** → password + expiry | Incognito asks for the password; stops after Turn off |
| ☐ | Invite by email | Share → Invite by email with your second email | In incognito: email → 6-digit code → opens. Another email gets no code |
| ☐ | Embed | Agency plan, enter the allowed site | Works only on that site |
| ☐ | Client portal | Turn on "Show in the client portal", check with the client login | The dashboard shows |
| ☐ | Schedule email | **Schedule** → **Send now** | PDF in the email (also with CSV turned on) |
| ☐ | PDF / CSV / PNG | The viewer's PDF button, the widget's `...` menu | The file downloads |
| ☐ | Live editing | One dashboard in two browsers, two different users, edit it | "Also editing: name", changes arrive in a few seconds |
| ☐ | Comments | Write in **Comments** | The other member sees it |
| ☐ | Alerts | **Alerts** → chart, above 100 | A notification within one hour (needs the worker) |
| ☐ | Access | In **Access** select only yourself | Analyst/Manager do not see the dashboard |
| ☐ | Folder | **Folder** button | Appears inside the folder in the list |
| ☐ | Archive | Delete it, then restore from Archived | It comes back, old links stay off |
| ☐ | Build with AI / Ask | Type in the box or use **Ask** | A draft dashboard / an answer (needs AI tokens and AI setup) |

## 7. Not available yet (do not test)

- Google Maps
- The other person's cursor in live editing
- City/state level on the map
- Connectors with OAuth or custom headers

## If you find a bug

Write: which feature, what you did, what you saw, and a screenshot. If there is an error in the terminal, include that too.
