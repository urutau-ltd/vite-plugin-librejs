/**
 * @module vite.config
 *
 * Configuration for the one-page happy-music scanner.
 */

import { defineConfig, type UserConfig } from "vite";
import { librejsPlugin } from "../../mod.ts";

/** Vite configuration for the framework-free example. */
const config: UserConfig = defineConfig({
    build: {
        rollupOptions: {
            input: {
                index: "index.html",
                excuses: "excuses/index.html",
            },
        },
    },
    plugins: [
        librejsPlugin({
            license: "AGPL-3.0-or-later",
            chunks: {
                // The entry is written in TypeScript, so point the @source line
                // at the real file instead of letting sourceBase guess a name.
                "index": {
                    source:
                        "https://example.com/vite-plugin-librejs/src/main.ts",
                },
                "styles": {
                    source:
                        "https://example.com/vite-plugin-librejs/src/styles.css",
                },
                // The excuse machine is a separate chunk and a separate
                // license. It is small enough to steal for your own party.
                "excuses": {
                    license: "MIT",
                    source:
                        "https://example.com/vite-plugin-librejs/src/excuses.ts",
                },
            },
        }),
    ],
});

export default config;
