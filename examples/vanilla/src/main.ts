// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * @module main
 *
 * The whole site, basically. A fake spirituality scanner for song titles.
 * Words that sound like bad weather get a pass. Everything else gets a score
 * between zero and three and a rude note.
 */

/** Words that suggest a song has some weather in it. */
const PASS_WORDS: readonly string[] = [
    "sad",
    "minor",
    "rain",
    "lonely",
    "blue",
    "grey",
    "melancholy",
    "quiet",
];

/** Verdicts for songs that fail the scan. */
const REJECTIONS: readonly string[] = [
    "0%. The beat is doing all the talking.",
    "1%. I found a feeling, but it was left there by the previous tenant.",
    "0%. This is a spreadsheet with a kick drum.",
    "2%. Someone whispered 'soul' near the microphone. It didn't stick.",
    "0%. The chorus is loud enough to cover the fact that there isn't one.",
    "1%. That's a hotel lobby with a house DJ.",
];

/** Verdicts for songs that scrape through. */
const PASSES: readonly string[] = [
    "Pass. There's weather in it. Turn it up.",
    "Pass. It knows how it feels. That's more than most songs manage.",
    "Pass. Slightly miserable. Perfect.",
    "Pass. That one has a basement. I trust it.",
];

/** Pick a random item from a non-empty list. */
const pick = <T>(items: readonly T[]): T => {
    const index: number = Math.floor(Math.random() * items.length);
    const item: T | undefined = items[index];
    if (item === undefined) {
        throw new Error("Cannot pick from an empty list.");
    }
    return item;
};

/** Whether a title mentions something suitably gloomy. */
const hasWeather = (title: string): boolean => {
    const lower: string = title.toLowerCase();
    return PASS_WORDS.some((word: string): boolean => lower.includes(word));
};

/** Form and output elements. */
const form: HTMLFormElement | null = document.querySelector("#scan-form");
const input: HTMLInputElement | null = document.querySelector("#song");
const verdict: HTMLParagraphElement | null = document.querySelector("#verdict");
const tally: HTMLParagraphElement | null = document.querySelector("#tally");

/** Counters for the tally under the scanner. */
let scanned: number = 0;
let allowed: number = 0;

/** Write a verdict and colour it according to the result. */
const showVerdict = (
    message: string,
    result: "pass" | "fail" | "empty",
): void => {
    if (verdict === null) {
        return;
    }
    verdict.textContent = message;
    verdict.dataset.result = result;
};

form?.addEventListener("submit", (event: SubmitEvent): void => {
    event.preventDefault();
    if (input === null || tally === null) {
        return;
    }

    const title: string = input.value.trim();
    if (title.length === 0) {
        showVerdict(
            "You have to name a song. Or type 'party'. I'm not picky.",
            "empty",
        );
        return;
    }

    const lower: string = title.toLowerCase();
    scanned += 1;

    if (lower === "party") {
        showVerdict("0%. You did this to yourself.", "fail");
    } else if (lower.includes("happy")) {
        showVerdict("0%. That's the whole problem.", "fail");
    } else if (hasWeather(title)) {
        allowed += 1;
        showVerdict(pick(PASSES), "pass");
    } else {
        showVerdict(pick(REJECTIONS), "fail");
    }

    tally.textContent = `${scanned} scanned. ${allowed} allowed through.`;
});
