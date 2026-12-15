# Yodawy Screenshot Helper (Chrome / Edge extension)

Lets the **Screenshot** tool (`TOOLS/screenshot.js`, TOOL-019) capture the current Odoo tab
instantly, with **no "Allow" prompt**, as an exact PNG of what Odoo shows.

Without this extension the tool still works: on Chrome/Edge it asks for "Allow" on every shot
(tab capture), and on other browsers it falls back to html2canvas.

## What it does, and does not do

- Runs only on `https://odoo.yodawy.com/*` (top frame). On every other site it does nothing.
- Captures only the visible part of the Odoo tab that asked, and only when that tab is active.
- The image goes back to the Screenshot tool on the same page, which copies it to the clipboard.
  Nothing is sent anywhere else.
- Chrome only allows this API with access to all sites (`<all_urls>`) or with `activeTab`, which
  works only when the extension icon is clicked. That is why Chrome's install dialog says it can
  "read and change all your data on all websites". The code (`background.js`, `content.js`,
  about 80 lines) refuses any request that does not come from an Odoo page.

## Install (each computer, once)

1. Download this folder (`EXTENSIONS/screenshot-helper`) to the computer and keep it in a fixed place.
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Turn on **Developer mode**.
4. Click **Load unpacked** and choose the `screenshot-helper` folder.
5. Reload Odoo. The Screenshot button now captures with no prompt.

For many computers, publish it as an **unlisted** item on the Chrome Web Store, or let IT force-install
it with the `ExtensionInstallForcelist` policy, so nobody needs Developer mode.

## Update

Change the files, raise `version` in `manifest.json`, then click the reload icon on the extension
card in `chrome://extensions` (or publish the new version).

---

## بالعربي

الـ extension دي بتخلي أداة السكرين شوت تاخد صورة تاب Odoo على طول **من غير ما Chrome يسأل Allow**،
والصورة بتطلع مطابقة بالظبط لشكل Odoo.

**التركيب (مرة واحدة على كل جهاز):**
1. نزّل فولدر `EXTENSIONS/screenshot-helper` على الجهاز وسيبه في مكان ثابت.
2. افتح `chrome://extensions`.
3. شغّل **Developer mode**.
4. دوس **Load unpacked** واختار فولدر `screenshot-helper`.
5. اعمل refresh لـ Odoo.

Chrome هيقول إنها تقدر "تقرأ وتغيّر بياناتك على كل المواقع"، وده لأن Chrome مش بيسمح بالتصوير
من غير الصلاحية دي. الكود نفسه شغال على `odoo.yodawy.com` بس وبيرفض أي طلب من أي مكان تاني.
