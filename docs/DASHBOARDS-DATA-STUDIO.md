# Data Studio and our Dashboards: what it is and how it works

## 1. The whole flow in 6 steps

In Data Studio: connect a data source → create a report → add charts → add filters → share.
It is the same here:

1. **Connect data.** Ads, leads, calls and so on are already in the app. If you have your own file, add a CSV or Google Sheet through **Your own data** on the Dashboards page.
2. **Create a dashboard.** Sidebar → **Dashboards**. Start from Blank, from a template, by converting a report, or with **Build with AI**.
3. **Add charts.** In the editor, choose a widget from the **Add** tab on the left side. You can also click or drag a field from the **Data** tab.
4. **Set up the chart.** Select the widget and set the source, group by, numbers, filters and style on the right side.
5. **Publish.** The editor saves the draft by itself. Viewers see the change only after you press **Publish**.
6. **Share.** Link, client portal, embed, email schedule, PDF.

## 2. Data sources

| Data Studio | Here | How it works |
|---|---|---|
| Google Ads connector | **Ad performance** | Daily spend, clicks and conversions of all connected ad platforms (Meta, Google and so on), in one source |
| Google Analytics | **Google Analytics** | Sessions, users and key events once you connect GA4 in Integrations |
| Search Console | **Search Console** | Clicks, impressions, CTR, position. Query or page, one at a time |
| Google Sheets | **Uploaded data** | Set the sheet to "Anyone with the link → Viewer" and paste the link. The Refresh button reads it again |
| File upload (CSV) | **Uploaded data** | Up to 900 KB, 20,000 rows, 20 sets |
| No match | **Leads, Lead ROI, Website, Calls, Offline sales, Shopify orders** | Our app's own data |
| PostgreSQL, MySQL | **Uploaded data → connect** | Give the connection address and a SELECT query. It runs read-only, only for servers reachable over the internet |
| BigQuery | **Uploaded data → connect** | The Google sign-in for BigQuery in Settings → Exports, then the project id and a SELECT query (max 1 GB scan in one read) |
| YouTube | **Uploaded data → connect** | The channel's @handle and your YouTube Data API key. Views, likes and comments of the latest 200 videos |
| Third-party connectors | **Uploaded data → connect → Web address** | Any https link that returns a CSV or JSON list. APIs that need a header/token are not supported yet |

Uploaded data takes the first date column of the file, two text columns (Category, Sub-category) and three number columns (Value 1, 2, 3). In a database query, keep the columns in this order.

Only Owner/Admin can create connections. Passwords and keys are saved encrypted. Data is read once right away and then once a day (the worker must be running); the Refresh button reads it now.

## 3. Charts

| Data Studio | Here | When to use |
|---|---|---|
| Scorecard | Scorecard | One big number and its change |
| Time series, Area | Time series (Line or Area) | Trend over time |
| Bar, Stacked bar | Bar chart, Stacked bars | Comparing groups |
| Pie, Donut | Pie / donut | Share of the total |
| Table | Table | Rows with several numbers |
| Pivot table | Pivot table (with heatmap) | Rows vs columns |
| Combo | Combo chart | Bar + line, two axes |
| Scatter, Bubble | Scatter / bubble | Relationship between two numbers |
| Gauge, Bullet | Gauge, Bullet | Progress against a target |
| Treemap | Treemap | Big and small parts |
| Sankey | Sankey | Flow from one field to another |
| Waterfall | Waterfall | Parts adding up to a total |
| Boxplot | Box plot | Spread of daily values |
| Candlestick | Candlestick | Four numbers: open, high, low, close |
| Timeline | Timeline | Who was active when |
| Funnel | Funnel | Drop at each stage |
| Community visualizations | **Custom visual** widget | Your own https page runs in a sandbox frame and gets only that chart's numbers. `/visuals/example.html` is a sample. It does not show on a public link, and becomes a table in the PDF |
| Geo chart | **World map** | If a field has a country name or 2-letter code (such as the Country column of Uploaded data), group by that field. Countries are shaded by the number; names that do not match are listed below. No city/state level. Becomes a table in the PDF |
| Google Maps | **Not available** | Needs a Google Maps API key |

**Chart options:**
- **Conditional formatting** (table, pivot, scorecard): a rule like "is above 100 → green".
- **Target lines:** a reference line on the chart.
- **Running total, Zoom bar, Show values:** on/off switches.
- **Viewers can pick metrics:** the viewer chooses the number.
- **Compare with previous period:** comparison with the earlier period.
- **Break down by:** splits one number into separate series by a field.

## 4. Filters and interaction

| Data Studio | How it works here |
|---|---|
| Date range control | Date picker at the top. The default range is in dashboard settings |
| Drop-down list | **List of values** control, or the Platform / Campaign / Lead source / Site switch |
| Input box | **Search box**: type and press Enter |
| Slider | **Slider**: "show rows with more than this much" |
| Data control / dimension switch | **Change the grouping** control |
| Parameters | **Parameters**: create a number, write `{p_name}` in a formula, the viewer can change it |
| Cross-filtering | Click a value in a chart and the other charts are filtered |
| Drill down | Choose the **Click to drill into** field on the widget; the viewer clicks to go in and uses Back to return |
| Chart filter | Add a filter in the widget's right panel |

Cross-filter and drill-down are only for logged-in team members. Not on the client and public links.

## 5. Formulas and blending

- **Calculated field:** write a name and formula in the Data panel, such as `{spend} / {leads}`.
- **Functions:** `if`, `and`, `or`, `not`, `min`, `max`, `abs`, `round`, `floor`, `ceil`, `sqrt`, `log`, `pow`, `coalesce`, and `> >= < <= = !=`.
- **Example:** `if({spend} > 0, {conversionValue} / {spend}, 0)`
- **Custom grouping (like CASE WHEN):** "if the campaign has 'diwali', then Festive". Match: contains, is exactly, starts with, ends with, is one of, matches pattern.
- **Blend:** **Add numbers from another source** in a chart. It joins only on date, platform or campaign, and two sources at a time.
- **Text and date formulas:** Data panel → Groupings → **Made from: A text or date formula**. This creates a new field that you can group by.
  - Text: `concat`, `upper`, `lower`, `proper`, `trim`, `left`, `right`, `substr`, `replace`, `split`, `extract` (regex), `length`, `contains`
  - Date: `year`, `quarter`, `month`, `monthname`, `dayname`, `dayofmonth`, `week`, `dayssince`
  - Example: `concat({platform}, " / ", split({campaign}, "_", 1))`, `monthname({date})`

## 6. Design

| Data Studio | Here |
|---|---|
| Multiple pages | Pages panel: add, rename, reorder, duplicate, hide from the PDF |
| Drag and resize | 12-column grid. Move with arrow keys, resize with Shift+arrows |
| Theme | Chart colours: Brand, Distinct colours, One colour |
| Text, image, shapes, line | Text, Image, Shape, Divider |
| Button, page link | Button widget: a page or an https link |
| URL embed | Embed widget |
| Report templates | Built-in templates and **Save as template** |
| Version history | **History**: restore an old version |

## 7. Sharing and team

| Data Studio | How it works here |
|---|---|
| Share link | Dashboard → **Share**: password, expiry, option to turn it off |
| Embed report | Embed link, Agency plan only, only on the listed sites |
| Email delivery | **Schedule**: daily/weekly/monthly PDF, CSV attach, date range, Slack message |
| Download PDF / CSV | PDF button in the viewer, CSV and PNG in each widget's menu |
| Invite people | **Access**: choose from workspace members. For outsiders use **Share → Invite by email**: only that address can open the link, using a 6-digit code sent by email |
| Real-time editing | Two people can edit at once: the name shows in "Also editing", and saved changes arrive in a few seconds. If both change the same thing, the later save keeps its own change. You cannot see the other person's cursor, and your undo history resets when their changes arrive |
| Comments | **Comments**: on the whole dashboard or on a chart |
| Data alerts | **Alerts**: app, email, Slack when a number goes above/below |
| Folders | **Folder** button |
| Trash | Archive: restore for up to 30 days, then deleted. The link and schedule stop as soon as you archive |
| Gemini / AI | **Build with AI** (creates a dashboard) and **Ask** (questions about the numbers) |

A client sees only the published dashboard that has been turned on for the portal.

## 8. What Data Studio has and we do not

- Google Maps, and city/state level on the map
- Seeing the other person's cursor and every keystroke instantly in live editing
- Connectors that need OAuth or custom headers (including YouTube's private analytics)

## 9. Plan and setup

- Dashboards need the Growth plan or higher: 10 per workspace on Growth, 50 on Agency.
- AI features use AI tokens.
- For the new features you must run `pnpm db:deploy` and restart the API and worker. Email needs SMTP, and scheduled things and alerts need the worker to be running.
