import { MAX_GUESSES, expect, getAnswer, getSuggestions, getWrongSets, guessSet, readShareText, startMode, test } from "./fixtures";

test.setTimeout(240_000);

test("share and give up buttons use their intended colors", async ({ page }) => {
  await page.goto("/index.html");
  await expect(page.locator("#shareResultsButton")).toHaveCSS("background-color", "rgb(68, 0, 226)");
  await expect(page.locator("#giveUpButton")).toHaveCSS("background-color", "rgb(244, 68, 10)");
});

test("footer shows social links and the fan content disclaimer", async ({ page }) => {
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/index.html");

    const footer = page.locator("footer");
    const linkedIn = footer.getByRole("link", { name: "LinkedIn" });
    const github = footer.getByRole("link", { name: "GitHub" });
    await expect(linkedIn).toHaveAttribute("href", "https://www.linkedin.com/in/julienplegault/");
    await expect(github).toHaveAttribute("href", "https://github.com/julienlegault/Priciest-Printing");
    for (const link of [linkedIn, github]) {
      await expect(link).toHaveAttribute("target", "_blank");
      await expect(link).toHaveAttribute("rel", "noopener noreferrer");
      await expect.poll(() => link.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBeGreaterThan(0);
    }
    await expect(footer).toContainText("Portions of Priciest Printing are unofficial Fan Content");
    await expect(footer).toContainText("Priciest Printing is not produced by or endorsed by Wizards of the Coast.");
    await expect(footer).not.toContainText("Asmrandle");
  }
});

test("how-to-play lays out set, price, and year in a readable grid", async ({ page }) => {
  await page.goto("/index.html");

  const help = page.locator("#howToPlay");
  const grid = help.locator(".how-to-play-grid");
  await expect(grid.locator(".how-to-play-label")).toHaveText(["Set", "Price", "Year"]);
  await expect(grid.locator(".how-to-play-line")).toHaveText([
    "🟩 correct set",
    "🟨 a full word matches the correct set",
    "🟥 no match.",
    "🟩 exact year",
    "🟨 within 2 years",
    "🟥 farther.",
  ]);
  const emojiLabels = grid.locator('[role="img"]');
  await expect(emojiLabels).toHaveCount(10);
  expect(await emojiLabels.evaluateAll(elements => elements.map(element => element.getAttribute("aria-label")))).toEqual([
    "Green", "Yellow", "Red",
    "Green", "Yellow", "Orange", "Red",
    "Green", "Yellow", "Red",
  ]);
  await expect(grid.locator(".how-to-play-info").nth(1)).toContainText(
    "Heat-map from 🟩 green (closest) through 🟨 yellow/🟧 orange to 🟥 red (farthest); dark box = no printing data.",
  );
  await expect(help.locator("p").first()).toHaveCSS("font-size", "16.8px");

  const styles = await grid.evaluate(element => {
    const computed = getComputedStyle(element);
    return {
      columns: computed.gridTemplateColumns,
      border: computed.borderTopWidth,
      cellDivider: getComputedStyle(element.querySelector(".how-to-play-label")!).borderRightWidth,
    };
  });
  expect(styles.columns.split(" ")).toHaveLength(2);
  expect(styles.border).not.toBe("0px");
  expect(styles.cellDivider).not.toBe("0px");
  await expect(grid.locator(".how-to-play-label").first()).toHaveCSS("display", "flex");

  const [priceLabel, priceInfo] = await Promise.all([
    grid.locator(".how-to-play-label").nth(1).boundingBox(),
    grid.locator(".how-to-play-info").nth(1).boundingBox(),
  ]);
  expect(priceLabel).not.toBeNull();
  expect(priceInfo).not.toBeNull();
  expect(priceInfo!.y).toBe(priceLabel!.y);
  expect(priceInfo!.height).toBe(priceLabel!.height);
});

test("the loaded game's how-to-play box stays above the footer", async ({ page }) => {
  await startMode(page, "practice");

  for (const width of [375, 768, 1280]) {
    await page.setViewportSize({ width, height: 800 });
    const help = page.locator("#gameHowToPlaySlot .how-to-play");
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
    const helpBox = await help.boundingBox();
    const footerBox = await page.locator("footer").boundingBox();
    expect(helpBox).not.toBeNull();
    expect(footerBox).not.toBeNull();
    expect(footerBox!.y).toBeGreaterThanOrEqual(helpBox!.y + helpBox!.height);
  }
});

test("daily run: 5 incorrect guesses then correct, share reflects the guesses", async ({ page, browser }) => {
  const answer = await getAnswer(browser, "daily");
  await startMode(page, "daily");
  const wrong = await getWrongSets(page, answer, 5);
  for (const set of wrong) {
    await guessSet(page, set);
    await expect(page.locator("#guessStatus")).toContainText("was not the highest-price printing.");
  }
  await expect(page.locator("#shareResultsButton")).toBeHidden();
  await guessSet(page, answer.set, answer.collectorNumber);
  await expect(page.locator("#guessStatus")).toContainText("Correct!");
  await expect(page.locator("#shareResultsButton")).toBeVisible();

  const lines = (await readShareText(page)).split("\n");
  expect(lines[0]).toBe("Priciest Printing 6/20");
  const emojis = Array.from(lines[1]);
  expect(emojis).toHaveLength(6);
  expect(emojis.slice(0, 5)).not.toContain("🟩");
  expect(emojis[5]).toBe("🟩");
  expect(lines.join("\n")).not.toContain("gave up");
  expect(lines.join("\n")).not.toContain("ran out");
});

test("practice run completes and does not allow sharing results", async ({ page, browser }) => {
  const answer = await getAnswer(browser, "practice");
  await startMode(page, "practice");
  const [wrong] = await getWrongSets(page, answer, 1);
  await guessSet(page, wrong);
  await guessSet(page, answer.set, answer.collectorNumber);
  await expect(page.locator("#guessStatus")).toContainText("Correct!");
  await expect(page.locator("#postWinActions")).toBeVisible();
  await expect(page.locator("#homeButton")).toBeVisible();
  await expect(page.locator("#shareResultsButton")).toBeHidden();
});

test.describe("set autocomplete", () => {
  for (const mode of ["daily", "practice"] as const) {
    test(`${mode}: set code and unique set-name word show the set`, async ({ page }) => {
      await startMode(page, mode);

      // Same set list the page loads.
      const payload = await page.evaluate(async () =>
        (await fetch("https://api.scryfall.com/sets")).json()) as {
        data: Array<{ code: string; name: string; set_type: string }>;
      };
      const sets = payload.data.filter(s => s.set_type !== "memorabilia");

      const wordCounts = new Map<string, number>();
      for (const set of sets) {
        for (const word of new Set(set.name.toLowerCase().split(/[^a-z]+/).filter(Boolean))) {
          wordCounts.set(word, (wordCounts.get(word) ?? 0) + 1);
        }
      }
      // A word that is in exactly one set name and is not a fragment of any other.
      const allNames = sets.map(s => s.name.toLowerCase());
      const target = sets.find(set =>
        set.name.toLowerCase().split(/[^a-z]+/).some(word =>
          word.length >= 6 && wordCounts.get(word) === 1 && allNames.filter(n => n.includes(word)).length === 1));
      expect(target).toBeTruthy();
      const uniqueWord = target!.name.toLowerCase().split(/[^a-z]+/).find(word =>
        word.length >= 6 && wordCounts.get(word) === 1 && allNames.filter(n => n.includes(word)).length === 1)!;

      const byCode = await getSuggestions(page, target!.code);
      expect(byCode.map(s => s.name)).toContain(target!.name);

      const byWord = await getSuggestions(page, uniqueWord);
      expect(byWord[0]).toEqual({ name: target!.name, code: target!.code });
    });
  }
});

test("daily run: giving up shows gave up text in share results", async ({ page, browser }) => {
  const answer = await getAnswer(browser, "daily");
  await startMode(page, "daily");
  const [wrong] = await getWrongSets(page, answer, 1);
  await guessSet(page, wrong);
  await page.locator("#giveUpButton").click();
  await expect(page.locator("#guessStatus")).toContainText("You gave up.");

  const text = await readShareText(page);
  expect(text).toContain("Priciest Printing X/20");
  expect(text).toContain("I gave up after 1 tries");
});

test("daily run: running out of guesses shows ran out text in share results", async ({ page, browser }) => {
  const answer = await getAnswer(browser, "daily");
  await startMode(page, "daily");
  for (const set of await getWrongSets(page, answer, MAX_GUESSES)) {
    await guessSet(page, set);
  }
  await expect(page.locator("#guessStatus")).toContainText("Out of guesses.");

  const text = await readShareText(page);
  expect(text).toContain("Priciest Printing X/20");
  expect(text).toContain("I ran out of guesses!");
});
