# Happy music is depressing

A two-page joke site about the kind of happy music that sounds like a conference
room with a smoke machine.

The home page has a fake spirituality scanner for song titles. Type something in
and it either lets the song through for having some weather in it or gives it a
low score and a rude note. The scanner only matches a few words. The numbers are
made up.

The second page is an excuse machine for leaving a party early. It gets its own
chunk and its own MIT license, mostly so the web labels page has something
interesting to list.

The bad jokes are the example's fault.

## What it demonstrates

- two HTML entries, so the plugin runs its HTML hook more than once
- `index` and `excuses` chunks, each wrapped in `@license` and `@license-end`
  comments
- a nested page that receives `href="../about/javascript.html"` instead of a
  root-absolute link
- a per-chunk MIT override for the excuse machine, next to the AGPL site code
- the generated `jslicense-labels1` web labels page, listing every script

## Running it

```sh
deno install
deno task dev        # local server with HMR
deno task build      # writes dist/
deno task preview    # serve the built site
```

After a build, look at:

```sh
head -3 dist/assets/index-*.js
head -3 dist/assets/excuses-*.js
sed -n '1,50p' dist/about/javascript.html
grep jslicense dist/index.html dist/excuses/index.html
```

The first two commands show the license headers. The third shows one table with
two licenses. The fourth shows the root link and the nested relative link.

## Layout

```txt
examples/vanilla/
├── index.html          # scanner
├── excuses/index.html  # nested excuse machine
├── src/
│   ├── main.ts         # scanner logic
│   ├── excuses.ts      # MIT-licensed excuse generator
│   └── styles.css      # plain CSS, system fonts only
├── vite.config.ts      # multi-page input + plugin options
└── deno.json
```

## License

The site is AGPL-3.0-or-later, same as the plugin. `src/excuses.ts` is MIT so
you can steal it for your own party.
