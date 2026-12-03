// SPDX-License-Identifier: MIT
/**
 * @module excuses
 *
 * A small excuse machine for the nested page. It gets its own chunk and its own
 * license so the example can show a mixed-license build without inventing a
 * second framework.
 */

/** Things you can say when the party has gone on long enough. */
const EXCUSES: readonly string[] = [
    "I have to go. My cat is doing that thing again.",
    "I promised a friend I'd listen to a sad record with them.",
    "I think I left the oven on in 2019.",
    "The DJ just played my least favourite chord.",
    "I can hear the chorus coming and I need to lie down.",
    "I'm allergic to smoke machines.",
    "I have to water a plant that died last month.",
    "I'm parked on a yellow line, emotionally.",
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

/** The button, the output, and the completely unnecessary counter. */
const button: HTMLButtonElement | null = document.querySelector(
    "#excuse-button",
);
const output: HTMLParagraphElement | null = document.querySelector("#excuse");
const tally: HTMLParagraphElement | null = document.querySelector(
    "#excuse-tally",
);

/** How many excuses have been handed out this session. */
let deployed: number = 0;

button?.addEventListener("click", (): void => {
    if (output === null || tally === null) {
        return;
    }
    output.textContent = pick(EXCUSES);
    deployed += 1;
    tally.textContent = `${deployed} excuse(s) deployed.`;
});
