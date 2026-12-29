// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Compatibility tests modelled on GNU LibreJS's own checking code.
 *
 * References (LibreJS 7.21.1, commit 3153d1d):
 * - common/checks.js: inline @license matching checks the magnet URI for
 *   exact equality against canonicalUrl entries.
 * - content/externalLicenseChecker.js + bg/ExternalLicenses.js: Web Labels
 *   rows are matched by license link text (case-insensitive) or exact
 *   canonical URL.
 * - common/license_definitions.json: canonical license metadata.
 */
import { assert, assertEquals } from "@std/assert";
import { getLicense, LICENSES } from "./licenses.ts";
import { librejsPlugin } from "./plugin.ts";

interface LibreJSDefinition {
    readonly identifier: string;
    readonly licenseName: string;
    readonly canonicalUrls: readonly string[];
}

// Subset of GNU LibreJS common/license_definitions.json covering the
// licenses exposed by this plugin.
const LIBREJS_DEFINITIONS: Readonly<Record<string, LibreJSDefinition>> = {
    "AGPL-3.0": {
        identifier: "AGPL-3.0",
        licenseName: "GNU AFFERO GENERAL PUBLIC LICENSE version 3",
        canonicalUrls: [
            "http://www.gnu.org/licenses/agpl-3.0.html",
            "magnet:?xt=urn:btih:0b31508aeb0634b347b8270c7bee4d411b5d4109&dn=agpl-3.0.txt",
        ],
    },
    "Apache-2.0": {
        identifier: "Apache-2.0",
        licenseName: "Apache License, Version 2.0",
        canonicalUrls: [
            "http://www.apache.org/licenses/LICENSE-2.0",
            "magnet:?xt=urn:btih:8e4f440f4c65981c5bf93c76d35135ba5064d8b7&dn=apache-2.0.txt",
        ],
    },
    "Artistic-2.0": {
        identifier: "Artistic-2.0",
        licenseName: "Artistic License 2.0",
        canonicalUrls: [
            "http://www.perlfoundation.org/artistic_license_2_0",
            "magnet:?xt=urn:btih:54fd2283f9dbdf29466d2df1a98bf8f65cafe314&dn=artistic-2.0.txt",
        ],
    },
    "BSD-3-Clause": {
        identifier: "BSD-3-Clause",
        licenseName: "BSD 3-Clause License",
        canonicalUrls: [
            "http://opensource.org/licenses/BSD-3-Clause",
            "magnet:?xt=urn:btih:c80d50af7d3db9be66a4d0a86db0286e4fd33292&dn=bsd-3-clause.txt",
        ],
    },
    "CC0-1.0": {
        identifier: "CC0-1.0",
        licenseName: "Creative Commons CC0 1.0 Universal",
        canonicalUrls: [
            "http://creativecommons.org/publicdomain/zero/1.0/legalcode",
            "magnet:?xt=urn:btih:90dc5c0be029de84e523b9b3922520e79e0e6f08&dn=cc0.txt",
        ],
    },
    "Expat": {
        identifier: "Expat",
        licenseName: "Expat License (sometimes called MIT Licensed)",
        canonicalUrls: [
            "http://www.jclark.com/xml/copying.txt",
            "magnet:?xt=urn:btih:d3d9a9a6595521f9666a5e94cc830dab83b65699&dn=expat.txt",
        ],
    },
    "GPL-2.0": {
        identifier: "GPL-2.0",
        licenseName: "GNU General Public License (GPL) version 2",
        canonicalUrls: [
            "http://www.gnu.org/licenses/gpl-2.0.html",
            "magnet:?xt=urn:btih:cf05388f2679ee054f2beb29a391d25f4e673ac3&dn=gpl-2.0.txt",
        ],
    },
    "GPL-3.0": {
        identifier: "GPL-3.0",
        licenseName: "GNU General Public License (GPL) version 3",
        canonicalUrls: [
            "http://www.gnu.org/licenses/gpl-3.0.html",
            "magnet:?xt=urn:btih:1f739d935676111cfff4b4693e3816e664797050&dn=gpl-3.0.txt",
        ],
    },
    "ISC": {
        identifier: "ISC",
        licenseName: "The ISC License",
        canonicalUrls: [
            "https://www.isc.org/downloads/software-support-policy/isc-license/",
            "magnet:?xt=urn:btih:b8999bbaf509c08d127678643c515b9ab0836bae&dn=ISC.txt",
        ],
    },
    "LGPL-2.1": {
        identifier: "LGPL-2.1",
        licenseName: "GNU Lesser General Public License, version 2.1",
        canonicalUrls: [
            "http://www.gnu.org/licenses/lgpl-2.1.html",
            "magnet:?xt=urn:btih:5de60da917303dbfad4f93fb1b985ced5a89eac2&dn=lgpl-2.1.txt",
        ],
    },
    "LGPL-3.0": {
        identifier: "LGPL-3.0",
        licenseName: "GNU Lesser General Public License, version 3",
        canonicalUrls: [
            "http://www.gnu.org/licenses/lgpl-3.0.html",
            "magnet:?xt=urn:btih:0ef1b8170b3b615170ff270def6427c317705f85&dn=lgpl-3.0.txt",
        ],
    },
    "MPL-2.0": {
        identifier: "MPL-2.0",
        licenseName: "Mozilla Public License Version 2.0",
        canonicalUrls: [
            "http://www.mozilla.org/MPL/2.0",
            "magnet:?xt=urn:btih:3877d6d54b3accd4bc32f8a48bf32ebc0901502a&dn=mpl-2.0.txt",
        ],
    },
};

const LIBREJS_LICENSES_BY_LABEL = new Map<string, LibreJSDefinition>();
for (const [key, definition] of Object.entries(LIBREJS_DEFINITIONS)) {
    for (
        const label of [
            definition.identifier,
            key,
            definition.licenseName,
        ]
    ) {
        LIBREJS_LICENSES_BY_LABEL.set(label.toUpperCase(), definition);
    }
}

const LIBREJS_LICENSES_BY_URL = new Map<string, LibreJSDefinition>();
for (const definition of Object.values(LIBREJS_DEFINITIONS)) {
    for (const url of definition.canonicalUrls) {
        LIBREJS_LICENSES_BY_URL.set(url, definition);
    }
}

const LIBREJS_MAGNETS = new Set(
    Object.values(LIBREJS_DEFINITIONS)
        .flatMap((definition) => definition.canonicalUrls)
        .filter((url) => url.startsWith("magnet:")),
);

// Mirrors checkMagnet() from GNU LibreJS common/checks.js.
const librejsCheckMagnet = (url: string): string | null => {
    const fixedUrl = url.replace(/&amp;/g, "&");
    for (const definition of Object.values(LIBREJS_DEFINITIONS)) {
        if (
            definition.canonicalUrls.some((canonicalUrl) =>
                canonicalUrl.startsWith("magnet:") && canonicalUrl === fixedUrl
            )
        ) {
            return definition.licenseName;
        }
    }
    return null;
};

// Mirrors ExternalLicenses.check() lookup from GNU LibreJS.
const librejsRecognizesWeblabel = (
    label: string,
    url: string,
): LibreJSDefinition | undefined => {
    const upperLabel = label.trim().toUpperCase();
    return LIBREJS_LICENSES_BY_LABEL.get(upperLabel) ??
        LIBREJS_LICENSES_BY_URL.get(url) ??
        LIBREJS_LICENSES_BY_LABEL.get(
            upperLabel.replace(/^GNU-|-(?:OR-LATER|ONLY)$/, ""),
        );
};

const decodeHtml = (value: string): string =>
    value
        .replaceAll("&quot;", '"')
        .replaceAll("&#39;", "'")
        .replaceAll("&lt;", "<")
        .replaceAll("&gt;", ">")
        .replaceAll("&amp;", "&");

// Exact opening and closing comment regexes from GNU LibreJS common/checks.js.
const LIBREJS_OPENING_LICENSE_RE = /^\s*\/\/\s*@license\s+(\S+)\s+(\S+).*$/mi;
const LIBREJS_CLOSING_LICENSE_RE = /^\s*\/\/\s*@license-end\s*/mi;

type GenerateBundleHook = (
    this: { emitFile: (file: { fileName: string; source: string }) => string },
    outputOptions: unknown,
    bundle: Record<string, unknown>,
) => void;

const runGenerateBundle = (
    plugin: ReturnType<typeof librejsPlugin>,
    bundle: Record<string, { type: string; name: string; code: string }>,
): Array<{ fileName: string; source: string }> => {
    const hook = plugin.generateBundle;
    const generateBundle =
        (typeof hook === "function"
            ? hook
            : hook?.handler) as unknown as GenerateBundleHook;
    assert(generateBundle !== undefined, "expected generateBundle hook");

    const emitted: Array<{ fileName: string; source: string }> = [];
    generateBundle.call(
        {
            emitFile(file: { fileName: string; source: string }): string {
                emitted.push(file);
                return file.fileName;
            },
        },
        {},
        bundle,
    );
    return emitted;
};

Deno.test("every built-in license magnet is accepted by GNU LibreJS", () => {
    for (const [spdxId, info] of Object.entries(LICENSES)) {
        assert(
            LIBREJS_MAGNETS.has(info.magnet),
            `${spdxId}: magnet is not canonical in GNU LibreJS`,
        );
        assert(
            librejsCheckMagnet(info.magnet) !== null,
            `${spdxId}: GNU LibreJS checkMagnet() rejects the magnet`,
        );
    }
});

Deno.test("every built-in license URL is canonical in GNU LibreJS", () => {
    for (const [spdxId, info] of Object.entries(LICENSES)) {
        assert(
            LIBREJS_LICENSES_BY_URL.has(info.url),
            `${spdxId}: URL is not canonical in GNU LibreJS`,
        );
    }
});

Deno.test("every built-in license weblabel is accepted by GNU LibreJS", () => {
    for (const [spdxId, info] of Object.entries(LICENSES)) {
        assert(
            librejsRecognizesWeblabel(info.label, info.url) !== undefined,
            `${spdxId}: GNU LibreJS web labels lookup rejects the entry`,
        );
    }
});

Deno.test("canonical URLs alone make built-in weblabels acceptable", () => {
    for (const [spdxId, info] of Object.entries(LICENSES)) {
        assert(
            librejsRecognizesWeblabel(
                "Localised human-readable label",
                info.url,
            ) !== undefined,
            `${spdxId}: canonical URL is not recognised independently of label`,
        );
    }
});

Deno.test("LibreJS weblabel oracle mirrors identifier alias fallback", () => {
    const gplOnly = librejsRecognizesWeblabel(
        "GPL-2.0-ONLY",
        "https://not-canonical.invalid/",
    );
    assertEquals(gplOnly?.identifier, "GPL-2.0");
    const agplOrLater = librejsRecognizesWeblabel(
        "agpl-3.0-or-later",
        "https://not-canonical.invalid/",
    );
    assertEquals(agplOrLater?.identifier, "AGPL-3.0");
    const expatLabel = librejsRecognizesWeblabel(
        "Expat License (sometimes called MIT Licensed)",
        "https://not-canonical.invalid/",
    );
    assertEquals(expatLabel?.identifier, "Expat");
});

Deno.test("plugin inline output parses as a LibreJS license block", () => {
    for (const spdxId of Object.keys(LICENSES)) {
        const originalCode = "fetch('/non-trivial.js');";
        const plugin = librejsPlugin({ license: spdxId });
        const bundle: Record<
            string,
            { type: string; name: string; code: string }
        > = {
            "assets/app.js": {
                type: "chunk",
                name: "app",
                code: originalCode,
            },
        };
        runGenerateBundle(plugin, bundle);
        const code = bundle["assets/app.js"].code;
        const opening = LIBREJS_OPENING_LICENSE_RE.exec(code);
        assert(opening !== null, `${spdxId}: no opening @license line`);
        assertEquals(opening[1], getLicense(spdxId)?.magnet);
        assertEquals(opening[2], spdxId);
        assert(
            librejsCheckMagnet(opening[1]) !== null,
            `${spdxId}: GNU LibreJS rejects the @license magnet`,
        );
        const afterOpening = code.slice(opening.index + opening[0].length);
        const closing = LIBREJS_CLOSING_LICENSE_RE.exec(afterOpening);
        assert(closing !== null, `${spdxId}: no closing @license-end line`);
        const blockBody = afterOpening.slice(0, closing.index);
        assert(
            blockBody.includes(originalCode),
            `${spdxId}: @license-end appears before the chunk body`,
        );
        const trailing = afterOpening.slice(
            closing.index + closing[0].length,
        ).trim();
        assertEquals(
            trailing,
            "",
            `${spdxId}: trailing unlicensed content after @license-end`,
        );
    }
});

Deno.test("plugin weblabel row is recognised by GNU LibreJS", () => {
    for (const spdxId of Object.keys(LICENSES)) {
        const plugin = librejsPlugin({
            license: spdxId,
            weblabelsPath: "about/javascript.html",
            inlineComments: false,
        });
        const emitted = runGenerateBundle(plugin, {
            "assets/app.js": {
                type: "chunk",
                name: "app",
                code: "fetch('/non-trivial.js');",
            },
        });
        assertEquals(emitted.length, 1);
        const labels = emitted[0]?.source ?? "";
        const row =
            /<td><a href="([^"]*)">[^<]*<\/a><\/td>\s*<td><a href="([^"]*)">([^<]*)<\/a><\/td>/
                .exec(labels);
        assert(row !== null, `${spdxId}: no license row emitted`);
        const licenseUrl = decodeHtml(row[2]);
        const licenseLabel = decodeHtml(row[3]);
        assert(
            librejsRecognizesWeblabel(licenseLabel, licenseUrl) !== undefined,
            `${spdxId}: generated weblabels row is rejected by GNU LibreJS`,
        );
        const scriptPath = decodeHtml(
            /<td><a href="([^"]*)">/.exec(labels)?.[1] ?? "",
        );
        const resolvedPath = new URL(
            scriptPath ?? "",
            "https://example.com/about/javascript.html",
        ).pathname;
        assertEquals(
            resolvedPath,
            "/assets/app.js",
            `${spdxId}: script link does not resolve relative to labels page`,
        );
    }
});

Deno.test("built-in aliases share canonical magnet and URL", () => {
    const aliasPairs: ReadonlyArray<readonly [string, string]> = [
        ["AGPL-3.0", "AGPL-3.0-or-later"],
        ["GPL-2.0", "GPL-2.0-or-later"],
        ["GPL-3.0", "GPL-3.0-or-later"],
        ["LGPL-2.1", "LGPL-2.1-or-later"],
        ["LGPL-3.0", "LGPL-3.0-or-later"],
    ];
    for (const [alias, canonical] of aliasPairs) {
        const aliasInfo = getLicense(alias);
        const canonicalInfo = getLicense(canonical);
        assert(aliasInfo !== undefined && canonicalInfo !== undefined);
        assert(aliasInfo.magnet === canonicalInfo.magnet);
        assert(aliasInfo.url === canonicalInfo.url);
    }
});
