# Data Studio aur hamare Dashboards: kya hai aur kaise chalta hai

## 1. Poora flow 6 step mein

Data Studio mein: data source jodo → report banao → chart daalo → filter lagao → share karo.
Hamare yahan bhi yahi hai:

1. **Data jodo.** Ads, leads, calls waghera app mein pehle se aate hain. Apni file ho to Dashboards page par **Your own data** se CSV ya Google Sheet daalo.
2. **Dashboard banao.** Sidebar → **Dashboards**. Khali (Blank) se, template se, report convert karke, ya **Build with AI** se.
3. **Chart daalo.** Editor mein left side ke **Add** tab se widget chuno. **Data** tab se field click ya drag bhi kar sakte ho.
4. **Chart set karo.** Widget chuno, right side mein source, group by, numbers, filter aur style set karo.
5. **Publish karo.** Editor apne aap draft save karta hai. **Publish** dabane par hi dekhne walon ko badlav dikhta hai.
6. **Share karo.** Link, client portal, embed, email schedule, PDF.

## 2. Data sources

| Data Studio | Hamare yahan | Kaise kaam karta hai |
|---|---|---|
| Google Ads connector | **Ad performance** | Sabhi connected ad platforms (Meta, Google waghera) ka daily spend, clicks, conversions, ek hi source mein |
| Google Analytics | **Google Analytics** | Integrations mein GA4 jodne par sessions, users, key events |
| Search Console | **Search Console** | Clicks, impressions, CTR, position. Query ya page, ek baar mein ek |
| Google Sheets | **Uploaded data** | Sheet ko "Anyone with the link → Viewer" karo, link paste karo. Refresh button se dobara padhta hai |
| File upload (CSV) | **Uploaded data** | 900 KB, 20,000 rows, 20 sets tak |
| Koi match nahi | **Leads, Lead ROI, Website, Calls, Offline sales, Shopify orders** | Hamare app ka apna data |
| PostgreSQL, MySQL | **Uploaded data → connect** | Connection address aur SELECT query do. Read-only chalti hai, sirf internet par pahunchne wale server |
| BigQuery | **Uploaded data → connect** | Settings → Exports mein BigQuery wala Google sign-in, phir project id aur SELECT query (ek read mein max 1 GB scan) |
| YouTube | **Uploaded data → connect** | Channel ka @handle aur aapki YouTube Data API key. Latest 200 videos ke views, likes, comments |
| Third-party connectors | **Uploaded data → connect → Web address** | Koi bhi https link jo CSV ya JSON list de. Header/token wale API abhi nahi |

Uploaded data mein file ka pehla date column, do text columns (Category, Sub-category) aur teen number columns (Value 1, 2, 3) liye jaate hain. Database query mein columns ka order isi hisaab se rakho.

Connections sirf Owner/Admin bana sakte hain. Password aur key encrypted save hote hain. Data ek baar turant aur phir din mein ek baar padha jaata hai (worker chalu hona chahiye); Refresh button se abhi bhi.

## 3. Charts

| Data Studio | Hamare yahan | Kab use karein |
|---|---|---|
| Scorecard | Scorecard | Ek bada number aur uska badlav |
| Time series, Area | Time series (Line ya Area) | Samay ke saath trend |
| Bar, Stacked bar | Bar chart, Stacked bars | Groups ki tulna |
| Pie, Donut | Pie / donut | Total mein hissa |
| Table | Table | Kai numbers ki rows |
| Pivot table | Pivot table (heatmap ke saath) | Rows vs columns |
| Combo | Combo chart | Bar + line, do axis |
| Scatter, Bubble | Scatter / bubble | Do numbers ka rishta |
| Gauge, Bullet | Gauge, Bullet | Target ke mukable progress |
| Treemap | Treemap | Bade-chhote hisse |
| Sankey | Sankey | Ek field se doosre mein flow |
| Waterfall | Waterfall | Hisse milkar total |
| Boxplot | Box plot | Daily values ka failaav |
| Candlestick | Candlestick | Chaar numbers: open, high, low, close |
| Timeline | Timeline | Kaun kab active tha |
| Funnel | Funnel | Stage-wise drop |
| Community visualizations | **Custom visual** widget | Aapka apna https page sandbox frame mein chalta hai aur sirf us chart ke numbers paata hai. `/visuals/example.html` namuna hai. Public link par nahi dikhta, PDF mein table banta hai |
| Geo chart | **World map** | Kisi field mein country ka naam ya 2-letter code ho (jaise Uploaded data ka Country column), usi se group karo. Desh number ke hisaab se shade hote hain; jo naam match nahi hote wo neeche likhe aate hain. City/state level nahi. PDF mein table banta hai |
| Google Maps | **Nahi hai** | Google Maps API key chahiye |

**Chart ke options:**
- **Conditional formatting** (table, pivot, scorecard): "is above 100 → green" jaisa rule.
- **Target lines:** chart par reference line.
- **Running total, Zoom bar, Show values:** on/off switch.
- **Viewers can pick metrics:** dekhne wala khud number chunta hai.
- **Compare with previous period:** pichle samay se tulna.
- **Break down by:** ek number ko kisi field ke hisaab se alag series mein todta hai.

## 4. Filters aur interaction

| Data Studio | Hamare yahan kaise chalta hai |
|---|---|
| Date range control | Upar date picker. Default range dashboard settings mein |
| Drop-down list | **List of values** control, ya Platform / Campaign / Lead source / Site switch |
| Input box | **Search box**: likho aur Enter |
| Slider | **Slider**: "itne se zyada wali rows dikhao" |
| Data control / dimension switch | **Change the grouping** control |
| Parameters | **Parameters**: ek number banao, formula mein `{p_naam}` likho, viewer badal sakta hai |
| Cross-filtering | Chart ki value par click, baaki charts filter ho jaate hain |
| Drill down | Widget mein **Click to drill into** field chuno, viewer click karke andar jaata hai, Back se wapas |
| Chart filter | Widget ke right panel mein filter lagao |

Cross-filter aur drill-down sirf team ke logged-in members ke liye hain. Client aur public link par nahi.

## 5. Formulas aur blending

- **Calculated field:** Data panel mein naam aur formula likho, jaise `{spend} / {leads}`.
- **Functions:** `if`, `and`, `or`, `not`, `min`, `max`, `abs`, `round`, `floor`, `ceil`, `sqrt`, `log`, `pow`, `coalesce`, aur `> >= < <= = !=`.
- **Example:** `if({spend} > 0, {conversionValue} / {spend}, 0)`
- **Custom grouping (CASE WHEN jaisa):** "campaign mein 'diwali' ho to Festive". Match: contains, is exactly, starts with, ends with, is one of, matches pattern.
- **Blend:** chart mein **Add numbers from another source**. Sirf date, platform ya campaign par judta hai, aur ek baar mein do sources.
- **Text aur date formula:** Data panel → Groupings → **Made from: A text or date formula**. Isse naya field banta hai jis par group kar sakte ho.
  - Text: `concat`, `upper`, `lower`, `proper`, `trim`, `left`, `right`, `substr`, `replace`, `split`, `extract` (regex), `length`, `contains`
  - Date: `year`, `quarter`, `month`, `monthname`, `dayname`, `dayofmonth`, `week`, `dayssince`
  - Example: `concat({platform}, " / ", split({campaign}, "_", 1))`, `monthname({date})`

## 6. Design

| Data Studio | Hamare yahan |
|---|---|
| Multiple pages | Pages panel: add, rename, reorder, duplicate, PDF se chhupao |
| Drag and resize | 12-column grid. Arrow keys se move, Shift+arrows se resize |
| Theme | Chart colours: Brand, Distinct colours, One colour |
| Text, image, shapes, line | Text, Image, Shape, Divider |
| Button, page link | Button widget: page ya https link |
| URL embed | Embed widget |
| Report templates | Built-in templates aur **Save as template** |
| Version history | **History**: purana version restore |

## 7. Sharing aur team

| Data Studio | Hamare yahan kaise |
|---|---|
| Share link | Dashboard → **Share**: password, expiry, band karne ka option |
| Embed report | Embed link, sirf Agency plan, sirf likhi hui sites par |
| Email delivery | **Schedule**: daily/weekly/monthly PDF, CSV attach, date range, Slack message |
| Download PDF / CSV | Viewer mein PDF button, har widget ke menu mein CSV aur PNG |
| Invite people | **Access**: workspace members mein se chuno. Bahar wale ko **Share → Invite by email**: sirf wahi address link khol sakta hai, email par aaye 6-digit code se |
| Real-time editing | Do log ek saath edit kar sakte hain: "Also editing" mein naam dikhta hai, save hue badlav kuch seconds mein aa jaate hain. Ek hi cheez dono badlein to baad wale save ka apna badlav rehta hai. Doosre ka cursor nahi dikhta, aur uske badlav aane par undo history reset hoti hai |
| Comments | **Comments**: poore dashboard ya kisi chart par |
| Data alerts | **Alerts**: number upar/neeche jaaye to app, email, Slack |
| Folders | **Folder** button |
| Trash | Archive: 30 din tak restore, uske baad delete. Archive karte hi link aur schedule band |
| Gemini / AI | **Build with AI** (dashboard banata hai) aur **Ask** (numbers par sawaal) |

Client ko sirf published dashboard dikhta hai jo portal ke liye on kiya gaya ho.

## 8. Jo Data Studio mein hai aur yahan nahi

- Google Maps, aur map par city/state level
- Live editing mein doosre ka cursor aur har keystroke turant dikhna
- Aise connectors jinhe OAuth ya custom header chahiye (YouTube ki private analytics bhi)

## 9. Plan aur setup

- Dashboards Growth plan se upar: Growth mein 10 per workspace, Agency mein 50.
- AI features AI tokens use karte hain.
- Nayi features ke liye `pnpm db:deploy` chala kar API aur worker restart karna zaroori hai. Email ke liye SMTP, scheduled cheezon aur alerts ke liye worker chalu hona chahiye.
