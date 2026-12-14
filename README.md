# Agarwal Automobiles · Fuel Ordering Dashboard

A one-page, zero-backend fuel-ordering dashboard for **Agarwal Automobiles (BPCL, Sagar)** built by **Gurgaon Consulting Group**. It reproduces our Excel inventory model exactly and runs directly on **GitHub Pages**.

---

## 1. Create the GitHub Repository

1. Go to [github.com](https://github.com) and sign in.
2. Click the **+** icon in the top-right corner and choose **New repository**.
3. Give it a name (for example, `agarwal-fuel-dashboard`).
4. Leave it set to **Public** (required for free GitHub Pages) and click **Create repository**.

---

## 2. Upload Your Files

Your repository should have the following folder structure:

```text
agarwal-fuel-dashboard/
├── index.html
├── style.css
├── app.js
├── README.md
├── data/
│   ├── history.csv
│   └── monthly.csv
└── assets/
    └── logo.png
```

To upload without using any coding tools:
1. On your new repository page, click **uploading an existing file** (or **Add file → Upload files**).
2. Drag and drop `index.html`, `style.css`, `app.js`, and `README.md` into the box, then click **Commit changes**.
3. Next, click **Add file → Upload files** again, and drag the entire `data` folder (containing `history.csv` and `monthly.csv`) and the `assets` folder (containing `logo.png`) onto the page.
4. Click **Commit changes**.

---

## 3. Turn On GitHub Pages

1. In your repository, click the **Settings** tab at the top.
2. In the left sidebar, click **Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**.
4. Under **Branch**, select **main** and **/ (root)**, then click **Save**.
5. Wait 1–2 minutes and refresh the **Pages** screen. A live link will appear at the top (e.g. `https://<your-username>.github.io/agarwal-fuel-dashboard/`).

> **Note for local use:** Do not double-click `index.html` directly from your computer — browsers block loading local CSV files that way. Always open the GitHub Pages link, or run `python -m http.server` in the folder and open `http://localhost:8000`.

---

## 4. Check the "Model verified" Badge

1. Open your live GitHub Pages link.
2. Look at the dark-green header bar next to **Gurgaon Consulting Group**.
3. Confirm that the green **✓ Model verified** badge is visible. This means the built-in self-tests matched the Excel model on both the daily forecast/decision test and the EOQ test. (You can also open your browser's Developer Console to inspect every individual `PASS` line.)

---

## 5. Daily Routine (Before 3:00 PM)

1. **Enter opening stock:** In the top panel, type this morning's dip-stick opening stock (after any morning delivery) for **Diesel**, **Petrol**, and **HSP**.
2. **Add yesterday's sales:** Fill in yesterday's date, litres sold for each fuel, and whether an order failed, then click **Add / Update Day**. (Saved automatically in your browser.)
3. **Read the decision banner:**
   - **Green banner (`ORDER 12,000 L TODAY: …`)** — place the order with BPCL before **3:00 PM** using the exact compartment split shown.
   - **Dark green banner (`NO ORDER TODAY`)** — no truck needed today.
4. **Weekly backup:** Once a week, click **Download updated history.csv** and save the file (or upload it back to `data/history.csv` on GitHub) so your newly entered days are permanently backed up.
