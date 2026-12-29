// SPDX-License-Identifier: AGPL-3.0-or-later
import {
    assert,
    assertEquals,
    assertStringIncludes,
    assertThrows,
} from "@std/assert";
import fs from "node:fs";
import { getLicense } from "./licenses.ts";
import { librejsPlugin } from "./plugin.ts";
import { generateWeblabelsHtml } from "./weblabels.ts";

type GenerateBundleHook = (
    this: { emitFile: (file: { fileName: string; source: string }) => string },
    outputOptions: unknown,
    bundle: Record<string, unknown>,
    isWrite: boolean,
) => void;

type TransformIndexHtmlHook = (
    this: unknown,
    html: string,
    context: { path: string },
) => Array<{
    tag?: string;
    attrs?: Record<string, string>;
    children?: string;
    injectTo?: string;
}>;

const asHook = <T>(hook: T | { handler: T } | undefined): T => {
    if (typeof hook === "function") {
        return hook as T;
    }

    const hookRecord = hook as { handler?: T } | null | undefined;
    if (typeof hookRecord?.handler === "function") {
        return hookRecord.handler;
    }

    throw new Error("Expected plugin hook to be defined.");
};

// is-wsl, pulled in by vite >= 8.4, probes /proc when imported. Deno only
// grants /proc access with --allow-all, so answer that single probe with
// "not WSL" instead of widening the test permissions.
const disableWslProbe = (): () => void => {
    const wslProbe = "/proc/sys/fs/binfmt_misc/WSLInterop";
    const existsSync = fs.existsSync;
    fs.existsSync =
        ((path: Parameters<typeof existsSync>[0]) =>
            path === wslProbe ? false : existsSync(path)) as typeof existsSync;
    return () => {
        fs.existsSync = existsSync;
    };
};

// Helper: run generateBundle and return mutated chunk codes.
const runGenerateBundle = (
    plugin: ReturnType<typeof librejsPlugin>,
    bundle: Record<string, { type: string; name?: string; code?: string }>,
): Record<string, string> => {
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        { emitFile: () => "" },
        {},
        bundle,
        true,
    );

    return Object.fromEntries(
        Object.entries(bundle)
            .filter(([, v]) => v.type === "chunk")
            .map(([k, v]) => [k, v.code ?? ""]),
    );
};

Deno.test("generateBundle injects LibreJS comments for JS-family chunks", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        sourceBase: "https://example.com/source/",
    });

    const result = runGenerateBundle(plugin, {
        "assets/app.mjs": {
            type: "chunk",
            name: "app",
            code: "console.log('ok');",
        },
    });

    const code = result["assets/app.mjs"] ?? "";
    assertStringIncludes(code, "// @license ");
    assertStringIncludes(code, " MIT");
    assertStringIncludes(
        code,
        "// @source https://example.com/source/app.js",
    );
    assertStringIncludes(code, "// @license-end");
});

Deno.test("generateBundle skips non-JS assets", () => {
    const plugin = librejsPlugin({ license: "MIT" });

    const bundle: Record<
        string,
        { type: string; name?: string; code?: string }
    > = {
        "assets/style.css": { type: "asset" },
        "assets/app.js": { type: "chunk", name: "app", code: "var x=1;" },
    };

    runGenerateBundle(plugin, bundle);

    // CSS asset is untouched (no code property to begin with)
    assertEquals(
        (bundle["assets/style.css"] as { code?: string }).code,
        undefined,
    );
    assertStringIncludes(bundle["assets/app.js"].code ?? "", "// @license");
});

Deno.test("chunk overrides can be keyed by logical chunk name", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        chunks: {
            vendor: {
                license: "Apache-2.0",
            },
        },
    });

    const result = runGenerateBundle(plugin, {
        "assets/vendor-123.js": {
            type: "chunk",
            name: "vendor",
            code: "console.log('vendor');",
        },
    });

    assertStringIncludes(result["assets/vendor-123.js"] ?? "", "Apache-2.0");
});

Deno.test("unsupported per-chunk licenses require an explicit magnet", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        chunks: {
            app: {
                license: "EUPL-1.2",
            },
        },
    });
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    assertThrows(
        () =>
            generateBundle.call(
                { emitFile: () => "" },
                {},
                {
                    "assets/app.js": {
                        type: "chunk",
                        name: "app",
                        code: "console.log('app');",
                    },
                },
                true,
            ),
        Error,
        'Chunk "assets/app.js" declares unsupported license "EUPL-1.2"',
    );
});

Deno.test("per-chunk unknown license with explicit magnet is accepted", () => {
    const magnet =
        "magnet:?xt=urn:btih:e4ae48d8b484fce88a6cf1d33d4a4bfcbc1fdcf1&dn=eupl-1.2.txt";
    const plugin = librejsPlugin({
        license: "MIT",
        chunks: {
            app: { license: "EUPL-1.2", magnet },
        },
    });
    const emitted: Array<{ fileName: string; source: string }> = [];
    const bundle: Record<
        string,
        { type: string; name?: string; code?: string }
    > = {
        "assets/app.js": { type: "chunk", name: "app", code: "x();" },
    };
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(file: { fileName: string; source: string }): string {
                emitted.push(file);
                return file.fileName;
            },
        },
        {},
        bundle,
        true,
    );

    const code = bundle["assets/app.js"].code ?? "";
    assertStringIncludes(code, `// @license ${magnet} EUPL-1.2`);
    const labels = emitted[0]?.source ?? "";
    assertStringIncludes(
        labels,
        `href="${magnet.replaceAll("&", "&amp;")}"`,
    );
    assertStringIncludes(labels, ">EUPL-1.2</a>");
});

Deno.test("per-chunk known license uses built-in magnet and weblabels data", () => {
    const plugin = librejsPlugin({
        license: "AGPL-3.0-or-later",
        chunks: {
            vendor: { license: "MIT" },
        },
    });
    const emitted: Array<{ fileName: string; source: string }> = [];
    const bundle: Record<
        string,
        { type: string; name?: string; code?: string }
    > = {
        "assets/vendor-123.js": {
            type: "chunk",
            name: "vendor",
            code: "x();",
        },
        "assets/app.js": { type: "chunk", name: "app", code: "y();" },
    };
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(file: { fileName: string; source: string }): string {
                emitted.push(file);
                return file.fileName;
            },
        },
        {},
        bundle,
        true,
    );

    const vendorCode = bundle["assets/vendor-123.js"].code ?? "";
    const appCode = bundle["assets/app.js"].code ?? "";
    assertStringIncludes(
        vendorCode,
        "magnet:?xt=urn:btih:d3d9a9a6595521f9666a5e94cc830dab83b65699&dn=expat.txt MIT",
    );
    assertStringIncludes(
        appCode,
        "magnet:?xt=urn:btih:0b31508aeb0634b347b8270c7bee4d411b5d4109&dn=agpl-3.0.txt AGPL-3.0-or-later",
    );
    const labels = emitted[0]?.source ?? "";
    assertStringIncludes(
        labels,
        'href="http://www.jclark.com/xml/copying.txt"',
    );
    assertStringIncludes(labels, ">Expat (MIT) License</a>");
    assertStringIncludes(
        labels,
        'href="http://www.gnu.org/licenses/agpl-3.0.html"',
    );
});

Deno.test("per-chunk source override alone preserves global license", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        chunks: {
            app: { source: "https://example.com/src/app.ts" },
        },
    });
    const emitted: Array<{ fileName: string; source: string }> = [];
    const bundle: Record<
        string,
        { type: string; name?: string; code?: string }
    > = {
        "assets/app.js": { type: "chunk", name: "app", code: "x();" },
    };
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(file: { fileName: string; source: string }): string {
                emitted.push(file);
                return file.fileName;
            },
        },
        {},
        bundle,
        true,
    );

    const code = bundle["assets/app.js"].code ?? "";
    assertStringIncludes(code, "&dn=expat.txt MIT");
    assertStringIncludes(code, "// @source https://example.com/src/app.ts");
    assertStringIncludes(
        emitted[0]?.source ?? "",
        'href="https://example.com/src/app.ts"',
    );
});

Deno.test("unsupported per-chunk license throws when only weblabels are enabled", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        inlineComments: false,
        chunks: {
            app: { license: "EUPL-1.2" },
        },
    });
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    assertThrows(
        () =>
            generateBundle.call(
                { emitFile: () => "" },
                {},
                {
                    "assets/app.js": {
                        type: "chunk",
                        name: "app",
                        code: "console.log('app');",
                    },
                },
                true,
            ),
        Error,
        'Chunk "assets/app.js" declares unsupported license "EUPL-1.2"',
    );
});

Deno.test("generateBundle emits sorted relative script links for weblabels", () => {
    const plugin = librejsPlugin({
        license: "AGPL-3.0-or-later",
        weblabelsPath: "about/javascript.html",
    });
    const emitted: Array<{ fileName: string; source: string }> = [];
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(file: { fileName: string; source: string }): string {
                emitted.push(file);
                return "weblabels";
            },
        },
        {},
        {
            "assets/z-last.js": {
                type: "chunk",
                fileName: "assets/z-last.js",
                name: "z-last",
                code: "",
            },
            "assets/a-first.js": {
                type: "chunk",
                fileName: "assets/a-first.js",
                name: "a-first",
                code: "",
            },
            "assets/ignored.css": {
                type: "asset",
                fileName: "assets/ignored.css",
                source: "",
            },
        },
        true,
    );

    assertEquals(emitted.length, 1);
    assertEquals(emitted[0]?.fileName, "about/javascript.html");
    const html = emitted[0]?.source ?? "";
    assertStringIncludes(html, "../assets/a-first.js");
    assertStringIncludes(html, "../assets/z-last.js");
    assertEquals(
        html.indexOf("../assets/a-first.js") <
            html.indexOf("../assets/z-last.js"),
        true,
    );
});

Deno.test("inlineComments: false skips comment injection", () => {
    const plugin = librejsPlugin({ license: "MIT", inlineComments: false });

    const result = runGenerateBundle(plugin, {
        "assets/app.js": { type: "chunk", name: "app", code: "var x=1;" },
    });

    assertEquals(result["assets/app.js"], "var x=1;");
});

Deno.test("transformIndexHtml injects a relative link to the weblabels page", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        weblabelsPath: "about/javascript.html",
    });
    const transformIndexHtml = asHook(
        plugin.transformIndexHtml,
    ) as unknown as TransformIndexHtmlHook;

    const tags = transformIndexHtml.call(
        {},
        "<html></html>",
        {
            path: "nested/index.html",
            filename: "/virtual/dist/nested/index.html",
        },
    );

    assertEquals(tags[0]?.attrs?.href, "../about/javascript.html");
    assertEquals(tags[0]?.attrs?.rel, "jslicense");
});

Deno.test("transformIndexHtml returns a complete body link descriptor", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        weblabelsPath: "about/javascript.html",
        licensePageTitle: "LibreJS metadata",
    });
    const transformIndexHtml = asHook(
        plugin.transformIndexHtml,
    ) as unknown as TransformIndexHtmlHook;

    const tags = transformIndexHtml.call(
        {},
        "<html></html>",
        { path: "index.html", filename: "/virtual/dist/index.html" },
    );

    assertEquals(tags, [
        {
            tag: "a",
            attrs: {
                href: "about/javascript.html",
                rel: "jslicense",
                style: "font-size:0.8em;opacity:0.7",
            },
            children: "LibreJS metadata",
            injectTo: "body",
        },
    ]);
});

Deno.test("transformIndexHtml escapes licensePageTitle in link text", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        licensePageTitle: "Licenses <b>& \"quoted\" 'single'",
    });
    const transformIndexHtml = asHook(
        plugin.transformIndexHtml,
    ) as unknown as TransformIndexHtmlHook;

    const tags = transformIndexHtml.call(
        {},
        "<html></html>",
        { path: "index.html", filename: "/virtual/dist/index.html" },
    );

    assertEquals(
        tags[0]?.children,
        "Licenses &lt;b&gt;&amp; &quot;quoted&quot; &#39;single&#39;",
    );
});

Deno.test("transformIndexHtml resolves links across nested output paths", () => {
    const cases: ReadonlyArray<
        readonly [pagePath: string, weblabelsPath: string, expected: string]
    > = [
        ["index.html", "about/javascript.html", "about/javascript.html"],
        [
            "nested/index.html",
            "about/javascript.html",
            "../about/javascript.html",
        ],
        [
            "a/b/index.html",
            "legal/about/javascript.html",
            "../../legal/about/javascript.html",
        ],
        ["about/index.html", "about/javascript.html", "javascript.html"],
        ["deep/index.html", "javascript.html", "../javascript.html"],
    ];

    for (const [pagePath, weblabelsPath, expected] of cases) {
        const plugin = librejsPlugin({ license: "MIT", weblabelsPath });
        const transformIndexHtml = asHook(
            plugin.transformIndexHtml,
        ) as unknown as TransformIndexHtmlHook;
        const tags = transformIndexHtml.call(
            {},
            "<html></html>",
            { path: pagePath, filename: `/virtual/dist/${pagePath}` },
        );
        assertEquals(
            tags[0]?.attrs?.href,
            expected,
            `${pagePath} -> ${weblabelsPath}`,
        );
    }
});

Deno.test("generateBundle resolves weblabel script links for nested pages", () => {
    const cases: ReadonlyArray<
        readonly [
            weblabelsPath: string,
            fileName: string,
            expected: string,
        ]
    > = [
        ["about/javascript.html", "assets/app.js", "../assets/app.js"],
        ["javascript.html", "assets/app.js", "assets/app.js"],
        [
            "legal/info/javascript.html",
            "assets/app.js",
            "../../assets/app.js",
        ],
        ["about/javascript.html", "about/app.js", "app.js"],
        ["assets/javascript.html", "assets/app.js", "app.js"],
    ];

    for (const [weblabelsPath, fileName, expected] of cases) {
        const plugin = librejsPlugin({ license: "MIT", weblabelsPath });
        const emitted: Array<{ fileName: string; source: string }> = [];
        const generateBundle = asHook(
            plugin.generateBundle,
        ) as unknown as GenerateBundleHook;
        generateBundle.call(
            {
                emitFile(file: { fileName: string; source: string }): string {
                    emitted.push(file);
                    return file.fileName;
                },
            },
            {},
            {
                [fileName]: {
                    type: "chunk",
                    name: "app",
                    code: "x();",
                },
            },
            true,
        );

        const html = emitted[0]?.source ?? "";
        const scriptHref = /<td><a href="([^"]*)">/.exec(html)?.[1];
        assertEquals(
            scriptHref,
            expected,
            `${weblabelsPath} -> ${fileName}`,
        );
    }
});

Deno.test("chunk overrides keyed by final fileName win over chunk.name", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        chunks: {
            vendor: { license: "Apache-2.0" },
            "assets/vendor-123.js": { license: "ISC" },
        },
    });

    const result = runGenerateBundle(plugin, {
        "assets/vendor-123.js": {
            type: "chunk",
            name: "vendor",
            code: "console.log('vendor');",
        },
    });

    assertStringIncludes(result["assets/vendor-123.js"] ?? "", " ISC");
});

Deno.test("custom global magnet is used for licenses outside the built-in map", () => {
    const plugin = librejsPlugin({
        license: "EUPL-1.2",
        magnet:
            "magnet:?xt=urn:btih:e4ae48d8b484fce88a6cf1d33d4a4bfcbc1fdcf1&dn=eupl-1.2.txt",
    });

    const result = runGenerateBundle(plugin, {
        "assets/app.js": { type: "chunk", name: "app", code: "x();" },
    });

    const code = result["assets/app.js"] ?? "";
    assertStringIncludes(code, "EUPL-1.2");
    assertStringIncludes(code, "e4ae48d8b484fce88a6cf1d33d4a4bfcbc1fdcf1");
});

Deno.test("unknown global license without magnet throws at plugin creation", () => {
    assertThrows(
        () => librejsPlugin({ license: "EUPL-1.2" }),
        Error,
        'License "EUPL-1.2" is not in the built-in map',
    );
});

Deno.test("invalid global magnet throws at plugin creation", () => {
    assertThrows(
        () => librejsPlugin({ license: "EUPL-1.2", magnet: "not-a-magnet" }),
        Error,
        "Invalid magnet URI",
    );
    assertThrows(
        () => librejsPlugin({ license: "MIT", magnet: "" }),
        Error,
        "Invalid magnet URI",
    );
    assertThrows(
        () => librejsPlugin({ license: "MIT", magnet: "magnet:?xt=bad value" }),
        Error,
        "Invalid magnet URI",
    );
});

Deno.test("invalid per-chunk magnet throws during bundle generation", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        chunks: {
            app: { license: "EUPL-1.2", magnet: "magnet:?xt=bad value" },
        },
    });
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    assertThrows(
        () =>
            generateBundle.call(
                { emitFile: () => "" },
                {},
                {
                    "assets/app.js": {
                        type: "chunk",
                        name: "app",
                        code: "x();",
                    },
                },
                true,
            ),
        Error,
        "Invalid magnet URI",
    );
});

Deno.test("per-chunk source override beats sourceBase", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        sourceBase: "https://example.com/src/",
        chunks: {
            vendor: {
                source:
                    "https://registry.npmjs.org/some-dep/-/some-dep-1.0.0.tgz",
            },
        },
    });

    const result = runGenerateBundle(plugin, {
        "assets/vendor.js": { type: "chunk", name: "vendor", code: "x();" },
        "assets/app.js": { type: "chunk", name: "app", code: "y();" },
    });

    assertStringIncludes(
        result["assets/vendor.js"] ?? "",
        "registry.npmjs.org",
    );
    assertStringIncludes(
        result["assets/app.js"] ?? "",
        "// @source https://example.com/src/app.js",
    );
});

Deno.test("generateBundle shifts source map mappings for prepended lines", () => {
    const run = (
        plugin: ReturnType<typeof librejsPlugin>,
        mappings: string,
    ): { chunkMappings: string; mapAssetSource: string } => {
        const map = {
            mappings,
            toString(): string {
                return JSON.stringify({ mappings: this.mappings });
            },
        };
        const bundle: Record<
            string,
            | {
                type: string;
                name: string;
                code: string;
                map: typeof map;
            }
            | { type: string; source: string }
        > = {
            "assets/app.js": {
                type: "chunk",
                name: "app",
                code: "x();",
                map,
            },
            "assets/app.js.map": {
                type: "asset",
                source: JSON.stringify({ mappings }),
            },
        };
        const generateBundle = asHook(
            plugin.generateBundle,
        ) as unknown as GenerateBundleHook;
        generateBundle.call({ emitFile: () => "" }, {}, bundle, true);
        const chunk = bundle["assets/app.js"] as { map: typeof map };
        const mapAsset = bundle["assets/app.js.map"] as { source: string };
        return {
            chunkMappings: chunk.map.mappings,
            mapAssetSource: mapAsset.source,
        };
    };

    assertEquals(
        run(
            librejsPlugin({
                license: "MIT",
                sourceBase: "https://example.com/src/",
            }),
            "AAAA",
        ),
        {
            chunkMappings: ";;AAAA",
            mapAssetSource: '{"mappings":";;AAAA"}',
        },
    );
    assertEquals(
        run(librejsPlugin({ license: "MIT" }), "AAAA"),
        {
            chunkMappings: ";AAAA",
            mapAssetSource: '{"mappings":";AAAA"}',
        },
    );
    assertEquals(
        run(
            librejsPlugin({ license: "MIT", inlineComments: false }),
            "AAAA",
        ),
        {
            chunkMappings: "AAAA",
            mapAssetSource: '{"mappings":"AAAA"}',
        },
    );
});

Deno.test("generateBundle wraps .js, .mjs and .cjs chunks", () => {
    const plugin = librejsPlugin({ license: "MIT" });

    const result = runGenerateBundle(plugin, {
        "assets/app.js": { type: "chunk", name: "app", code: "a();" },
        "assets/app.mjs": { type: "chunk", name: "app-mjs", code: "b();" },
        "assets/app.cjs": { type: "chunk", name: "app-cjs", code: "c();" },
    });

    for (const fileName of Object.keys(result)) {
        assertStringIncludes(
            result[fileName] ?? "",
            `// @license `,
            fileName,
        );
        assertStringIncludes(
            result[fileName] ?? "",
            "// @license-end",
            fileName,
        );
    }
});

Deno.test("generateBundle skips non-chunk assets even when named .js", () => {
    const plugin = librejsPlugin({ license: "MIT" });
    const emitted: Array<{ fileName: string; source: string }> = [];
    const bundle: Record<
        string,
        { type: string; name?: string; code?: string; fileName?: string }
    > = {
        "assets/fake.js": {
            type: "asset",
            fileName: "assets/fake.js",
            code: "not a chunk",
        },
        "assets/app.jsx": {
            type: "chunk",
            name: "app-jsx",
            code: "x();",
        },
        "assets/real.js": {
            type: "chunk",
            name: "real",
            code: "y();",
        },
    };
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(file: { fileName: string; source: string }): string {
                emitted.push(file);
                return file.fileName;
            },
        },
        {},
        bundle,
        true,
    );

    assertEquals(bundle["assets/fake.js"].code, "not a chunk");
    assertEquals(bundle["assets/app.jsx"].code, "x();");
    assertStringIncludes(bundle["assets/real.js"].code ?? "", "// @license ");
    const labels = emitted[0]?.source ?? "";
    assertStringIncludes(labels, "real.js");
    assert(
        !labels.includes("fake.js"),
        "non-chunk .js asset should not appear in weblabels",
    );
    assert(
        !labels.includes("app.jsx"),
        ".jsx chunk should not appear in weblabels",
    );
});

Deno.test("injectLicenseLink: false skips link injection", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        injectLicenseLink: false,
    });
    const transformIndexHtml = asHook(
        plugin.transformIndexHtml,
    ) as unknown as TransformIndexHtmlHook;

    const tags = transformIndexHtml.call(
        {},
        "<html></html>",
        { path: "index.html", filename: "/virtual/dist/index.html" },
    );

    assertEquals(tags.length, 0);
});

Deno.test("weblabels: false leaves injected link controlled by injectLicenseLink", () => {
    const plugin = librejsPlugin({ license: "MIT", weblabels: false });
    const transformIndexHtml = asHook(
        plugin.transformIndexHtml,
    ) as unknown as TransformIndexHtmlHook;
    const tags = transformIndexHtml.call(
        {},
        "<html></html>",
        { path: "index.html", filename: "/virtual/dist/index.html" },
    );
    assertEquals(tags.length, 1);
    assertEquals(tags[0]?.attrs?.href, "about/javascript.html");

    const bothDisabled = librejsPlugin({
        license: "MIT",
        weblabels: false,
        injectLicenseLink: false,
    });
    const disabledHook = asHook(
        bothDisabled.transformIndexHtml,
    ) as unknown as TransformIndexHtmlHook;
    assertEquals(
        disabledHook.call(
            {},
            "<html></html>",
            { path: "index.html", filename: "/virtual/dist/index.html" },
        ).length,
        0,
    );
});

Deno.test("weblabels: false emits no labels page but still injects comments", () => {
    const plugin = librejsPlugin({ license: "MIT", weblabels: false });
    let emitted = false;
    const bundle: Record<
        string,
        { type: string; name?: string; code?: string }
    > = {
        "assets/app.js": { type: "chunk", name: "app", code: "x();" },
    };
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(): string {
                emitted = true;
                return "";
            },
        },
        {},
        bundle,
        true,
    );

    assertEquals(emitted, false);
    assertStringIncludes(bundle["assets/app.js"].code ?? "", "// @license ");
    assertStringIncludes(bundle["assets/app.js"].code ?? "", "// @license-end");
});

Deno.test("inlineComments: false still emits weblabels", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        inlineComments: false,
        sourceBase: "https://example.com/src/",
    });
    const emitted: Array<{ fileName: string; source: string }> = [];
    const bundle: Record<
        string,
        { type: string; name?: string; code?: string }
    > = {
        "assets/app.js": { type: "chunk", name: "app", code: "x();" },
    };
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(file: { fileName: string; source: string }): string {
                emitted.push(file);
                return file.fileName;
            },
        },
        {},
        bundle,
        true,
    );

    assertEquals(bundle["assets/app.js"].code, "x();");
    assertEquals(emitted.length, 1);
    assertStringIncludes(
        emitted[0]?.source ?? "",
        'href="../assets/app.js"',
    );
});

Deno.test("disabling inline comments and weblabels leaves chunks untouched", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        inlineComments: false,
        weblabels: false,
    });
    let emitted = false;
    const bundle: Record<
        string,
        { type: string; name?: string; code?: string }
    > = {
        "assets/app.js": { type: "chunk", name: "app", code: "x();" },
    };
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(): string {
                emitted = true;
                return "";
            },
        },
        {},
        bundle,
        true,
    );

    assertEquals(emitted, false);
    assertEquals(bundle["assets/app.js"].code, "x();");
});

Deno.test("licensePageTitle appears in the generated labels page", () => {
    const plugin = librejsPlugin({
        license: "MIT",
        licensePageTitle: "LibreJS metadata",
    });
    const emitted: Array<{ source: string }> = [];
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(file: { fileName: string; source: string }): string {
                emitted.push(file);
                return "weblabels";
            },
        },
        {},
        { "assets/app.js": { type: "chunk", name: "app", code: "x();" } },
        true,
    );

    assertStringIncludes(
        emitted[0]?.source ?? "",
        "<title>LibreJS metadata</title>",
    );
    assertStringIncludes(emitted[0]?.source ?? "", "<h1>LibreJS metadata</h1>");
});

Deno.test("getLicense resolves built-in licenses and undefined otherwise", () => {
    assertEquals(getLicense("MIT")?.label, "Expat (MIT) License");
    assertEquals(getLicense("EUPL-1.2"), undefined);
});

Deno.test("getLicense ignores inherited object properties", () => {
    for (
        const key of ["__proto__", "constructor", "toString", "hasOwnProperty"]
    ) {
        assertEquals(getLicense(key), undefined, key);
    }
});

Deno.test("undefined fileName override falls back to chunkName override", () => {
    const chunks = {
        "assets/app.js": undefined,
        app: { license: "Apache-2.0" },
    } as unknown as Record<string, { license: string }>;
    const plugin = librejsPlugin({ license: "MIT", chunks });

    const result = runGenerateBundle(plugin, {
        "assets/app.js": { type: "chunk", name: "app", code: "x();" },
    });

    assertStringIncludes(result["assets/app.js"] ?? "", " Apache-2.0");
});

Deno.test("chunk override lookup ignores inherited properties", () => {
    const inheritedChunks = Object.create({
        app: { license: "EUPL-1.2" },
    }) as Record<string, { license: string }>;
    const plugin = librejsPlugin({
        license: "MIT",
        chunks: inheritedChunks,
    });

    const result = runGenerateBundle(plugin, {
        "assets/app.js": { type: "chunk", name: "app", code: "x();" },
    });

    const code = result["assets/app.js"] ?? "";
    assertStringIncludes(code, "&dn=expat.txt MIT");
    assert(!code.includes("EUPL-1.2"));
});

Deno.test("generateWeblabelsHtml produces a complete standalone document", () => {
    const html = generateWeblabelsHtml([
        {
            scriptPath: "/assets/app.js",
            scriptName: "app.js",
            licenseLabel: "Expat (MIT) License",
            licenseUrl: "https://spdx.org/licenses/MIT.html",
            sourcePath: "https://example.com/src/app.js",
        },
    ]);

    assertStringIncludes(html, "<!DOCTYPE html>");
    assertStringIncludes(html, 'id="jslicense-labels1"');
    assertStringIncludes(html, "Expat (MIT) License");
    assertStringIncludes(html, "https://example.com/src/app.js");
    assertStringIncludes(html, "<h1>JavaScript License Information</h1>");
});

Deno.test("generateWeblabelsHtml escapes HTML metacharacters in every field", () => {
    const html = generateWeblabelsHtml(
        [
            {
                scriptPath: "/assets/a&b.js",
                scriptName: "a<b>\"c'&.js",
                licenseLabel: "L&<c>",
                licenseUrl: 'https://example.com/?a=1&b="2"',
                sourcePath: "https://example.com/src?a=1&b=<x>",
            },
        ],
        'Title <&> "x"',
    );

    assertStringIncludes(
        html,
        "<title>Title &lt;&amp;&gt; &quot;x&quot;</title>",
    );
    assertStringIncludes(html, "<h1>Title &lt;&amp;&gt; &quot;x&quot;</h1>");
    assertStringIncludes(html, 'href="/assets/a&amp;b.js"');
    assertStringIncludes(html, ">a&lt;b&gt;&quot;c&#39;&amp;.js</a>");
    assertStringIncludes(
        html,
        'href="https://example.com/?a=1&amp;b=&quot;2&quot;"',
    );
    assertStringIncludes(html, ">L&amp;&lt;c&gt;</a>");
    assertStringIncludes(
        html,
        'href="https://example.com/src?a=1&amp;b=&lt;x&gt;"',
    );
    assertStringIncludes(html, ">src?a=1&amp;b=&lt;x&gt;</a>");
});

Deno.test("generateWeblabelsHtml leaves the source cell empty when omitted", () => {
    const html = generateWeblabelsHtml([
        {
            scriptPath: "../assets/app.js",
            scriptName: "app.js",
            licenseLabel: "Expat (MIT) License",
            licenseUrl: "http://www.jclark.com/xml/copying.txt",
        },
    ]);

    assertStringIncludes(html, "<title>JavaScript License Information</title>");
    assertStringIncludes(html, "<td></td>");
    assertEquals(html.match(/<tr>/g)?.length, 2);
    assertEquals(html.match(/<td>/g)?.length, 3);
});

Deno.test("generateBundle emits weblabels with source links from sourceBase and overrides", () => {
    const plugin = librejsPlugin({
        license: "AGPL-3.0-or-later",
        sourceBase: "https://example.com/src",
        chunks: {
            "assets/vendor-123.js": {
                source: "https://example.com/vendor/vendor.tar.gz",
            },
        },
    });
    const emitted: Array<{ fileName: string; source: string }> = [];
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(file: { fileName: string; source: string }): string {
                emitted.push(file);
                return file.fileName;
            },
        },
        {},
        {
            "assets/vendor-123.js": {
                type: "chunk",
                name: "vendor",
                code: "x();",
            },
            "assets/app.js": {
                type: "chunk",
                name: "app",
                code: "y();",
            },
        },
        true,
    );

    const html = emitted[0]?.source ?? "";
    assertStringIncludes(
        html,
        'href="https://example.com/vendor/vendor.tar.gz"',
    );
    assertStringIncludes(html, ">vendor.tar.gz</a>");
    assertStringIncludes(
        html,
        'href="https://example.com/src/app.js"',
    );
    assertStringIncludes(html, ">app.js</a>");
});

Deno.test("generateBundle skips weblabels when the bundle has no JS chunks", () => {
    const plugin = librejsPlugin({ license: "MIT" });
    let emitted = false;
    const generateBundle = asHook(
        plugin.generateBundle,
    ) as unknown as GenerateBundleHook;

    generateBundle.call(
        {
            emitFile(): string {
                emitted = true;
                return "";
            },
        },
        {},
        {
            "assets/style.css": {
                type: "asset",
                fileName: "assets/style.css",
                source: "",
            },
        },
        true,
    );

    assertEquals(emitted, false);
});

Deno.test("real vite build handles nested pages, overrides and custom labels path", async () => {
    const root = await Deno.makeTempDir({ prefix: "librejs-vite-e2e-" });
    const restoreWslProbe = disableWslProbe();
    try {
        await Deno.writeTextFile(
            `${root}/index.html`,
            `<!doctype html><html><head></head><body><script type="module" src="/src/main.js"></script></body></html>`,
        );
        await Deno.mkdir(`${root}/nested`);
        await Deno.writeTextFile(
            `${root}/nested/page.html`,
            `<!doctype html><html><head></head><body><script type="module" src="/src/page.js"></script></body></html>`,
        );
        await Deno.mkdir(`${root}/src`);
        await Deno.writeTextFile(
            `${root}/src/main.js`,
            `import("./heavy.js").then(({ answer }) => console.log(answer));\n`,
        );
        await Deno.writeTextFile(
            `${root}/src/heavy.js`,
            `export const answer = 42;\n`,
        );
        await Deno.writeTextFile(
            `${root}/src/page.js`,
            `console.log("nested page");\n`,
        );

        const { build } = await import("vite");
        await build({
            root,
            configFile: false,
            logLevel: "silent",
            build: {
                rollupOptions: {
                    input: {
                        index: `${root}/index.html`,
                        "nested/page": `${root}/nested/page.html`,
                    },
                },
            },
            plugins: [
                librejsPlugin({
                    license: "AGPL-3.0-or-later",
                    sourceBase: "https://example.com/src/",
                    weblabelsPath: "legal/info/javascript.html",
                    licensePageTitle: "Licenses <&>",
                    chunks: {
                        heavy: {
                            license: "MIT",
                            source: "https://example.com/lib/heavy.js",
                        },
                    },
                }),
            ],
        });

        const dist = `${root}/dist`;
        const jsFiles = [...Deno.readDirSync(`${dist}/assets`)]
            .map((entry) => entry.name)
            .filter((name) => name.endsWith(".js"));
        assertEquals(jsFiles.length, 3);

        const heavyFile = jsFiles.find((name) => name.startsWith("heavy-"));
        assert(heavyFile !== undefined, "expected a heavy chunk");
        const heavyCode = await Deno.readTextFile(
            `${dist}/assets/${heavyFile}`,
        );
        assertStringIncludes(
            heavyCode,
            "// @license magnet:?xt=urn:btih:d3d9a9a6595521f9666a5e94cc830dab83b65699&dn=expat.txt MIT",
        );
        assertStringIncludes(
            heavyCode,
            "// @source https://example.com/lib/heavy.js",
        );
        assertStringIncludes(heavyCode, "// @license-end");

        for (const name of jsFiles) {
            const code = await Deno.readTextFile(`${dist}/assets/${name}`);
            assertStringIncludes(code, "// @license ");
            assertStringIncludes(code, "// @license-end");
            if (name !== heavyFile) {
                assertStringIncludes(
                    code,
                    "&dn=agpl-3.0.txt AGPL-3.0-or-later",
                );
                assertStringIncludes(
                    code,
                    "// @source https://example.com/src/",
                );
            }
        }

        const labels = await Deno.readTextFile(
            `${dist}/legal/info/javascript.html`,
        );
        assertStringIncludes(labels, "<title>Licenses &lt;&amp;&gt;</title>");
        assertStringIncludes(labels, "<h1>Licenses &lt;&amp;&gt;</h1>");
        assertStringIncludes(
            labels,
            'href="http://www.jclark.com/xml/copying.txt"',
        );
        assertStringIncludes(labels, ">Expat (MIT) License</a>");
        assertStringIncludes(
            labels,
            'href="http://www.gnu.org/licenses/agpl-3.0.html"',
        );
        for (const name of jsFiles) {
            assertStringIncludes(
                labels,
                `href="../../assets/${name}"`,
            );
        }

        const indexHtml = await Deno.readTextFile(`${dist}/index.html`);
        assertStringIncludes(
            indexHtml,
            'href="legal/info/javascript.html"',
        );
        assertStringIncludes(indexHtml, ">Licenses &lt;&amp;&gt;</a>");

        const nestedHtml = await Deno.readTextFile(
            `${dist}/nested/page.html`,
        );
        assertStringIncludes(
            nestedHtml,
            'href="../legal/info/javascript.html"',
        );
        assertStringIncludes(nestedHtml, 'rel="jslicense"');
        assertStringIncludes(nestedHtml, ">Licenses &lt;&amp;&gt;</a>");
    } finally {
        restoreWslProbe();
        await Deno.remove(root, { recursive: true });
    }
});

Deno.test("real vite build emits LibreJS-compliant output", async () => {
    const root = await Deno.makeTempDir({ prefix: "librejs-vite-e2e-" });
    const restoreWslProbe = disableWslProbe();
    try {
        await Deno.writeTextFile(
            `${root}/index.html`,
            `<!doctype html><html><head></head><body><script type="module" src="/src/main.js"></script></body></html>`,
        );
        await Deno.mkdir(`${root}/src`);
        await Deno.writeTextFile(
            `${root}/src/main.js`,
            `export const msg = "hello librejs";\nconsole.log(msg);\n`,
        );

        const { build } = await import("vite");
        await build({
            root,
            configFile: false,
            logLevel: "silent",
            build: { sourcemap: true },
            plugins: [
                librejsPlugin({
                    license: "AGPL-3.0-or-later",
                    sourceBase: "https://example.com/src/",
                }),
            ],
        });

        const dist = `${root}/dist`;
        const jsFile = [...Deno.readDirSync(`${dist}/assets`)]
            .map((entry) => entry.name)
            .find((name) => name.endsWith(".js"));
        assert(jsFile !== undefined, "expected a built JS chunk");

        const code = await Deno.readTextFile(`${dist}/assets/${jsFile}`);
        assertStringIncludes(
            code,
            "// @license magnet:?xt=urn:btih:0b31508aeb0634b347b8270c7bee4d411b5d4109&dn=agpl-3.0.txt AGPL-3.0-or-later",
        );
        assertStringIncludes(
            code,
            "// @source https://example.com/src/index.js",
        );
        assertStringIncludes(code, "// @license-end");

        const sourceMap = JSON.parse(
            await Deno.readTextFile(`${dist}/assets/${jsFile}.map`),
        );
        assert(
            sourceMap.mappings.startsWith(";;"),
            "source map must shift by the two prepended comment lines",
        );

        const labels = await Deno.readTextFile(
            `${dist}/about/javascript.html`,
        );
        assertStringIncludes(labels, 'id="jslicense-labels1"');
        assertStringIncludes(labels, `href="../assets/${jsFile}"`);

        const html = await Deno.readTextFile(`${dist}/index.html`);
        assertStringIncludes(html, 'rel="jslicense"');
        assertStringIncludes(html, 'href="about/javascript.html"');
    } finally {
        restoreWslProbe();
        await Deno.remove(root, { recursive: true });
    }
});
