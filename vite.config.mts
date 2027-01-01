import { readFileSync } from "node:fs"
import path from "node:path"
import { svelte } from "@sveltejs/vite-plugin-svelte"
import tailwindcss from "@tailwindcss/vite"
import type { AtRule, Rule } from "postcss"
import { defineConfig, type Plugin } from "vite"

const src = path.join(import.meta.dirname, "src")

/**
 * Builds the web app manifest. Vite would only copy it, with a hash in its name and without the icons it names. The
 * page links it with `vite-ignore`, and the dev server serves the file as it is.
 */
function webManifest(): Plugin {
	const name = "manifest.webmanifest"
	return {
		name: "web-manifest",
		apply: "build",
		generateBundle() {
			const manifest = JSON.parse(readFileSync(path.join(src, name), "utf8"))
			for (const icon of manifest.icons) {
				const file = path.join(src, icon.src)
				const asset = this.emitFile({
					type: "asset",
					name: path.basename(file),
					originalFileName: path.relative(src, file),
					source: readFileSync(file),
				})
				icon.src = this.getFileName(asset)
			}
			this.emitFile({ type: "asset", fileName: name, source: JSON.stringify(manifest) })
		},
	}
}

/**
 * Keeps the old styles (Bootstrap) away from the parts with the new look: both use the same class names. `:where` doesn't
 * change which rule wins. Until Bootstrap is gone.
 */
const oldStylesOutsideOfNewUi = {
	postcssPlugin: "old-styles",
	Rule(rule: Rule) {
		const { file } = rule.source?.input ?? {}
		const isInKeyframes = rule.parent?.type === "atrule" && (rule.parent as AtRule).name.endsWith("keyframes")
		const limit = ":where(:not(.new-ui, .new-ui *))"
		if (!file?.endsWith("styles.scss") || isInKeyframes || rule.selector.includes(limit)) return
		rule.selectors = rule.selectors.map((selector) =>
			// before a pseudo element, e.g. ::before, or one in the old notation
			selector.replace(/(::[\w-]+.*|:(before|after))?$/, `${limit}$1`)
		)
	},
}

export default defineConfig({
	root: src,
	// relative, because the desktop app loads the page from file:// and the website is in a subfolder
	base: "./",
	publicDir: false,
	plugins: [tailwindcss(), svelte({ configFile: false }), webManifest()],
	resolve: {
		// text-to-svg needs it while it is loaded, for the path of a font that the app doesn't use
		alias: [{ find: /^path$/, replacement: path.join(src, "scripts/pathStub.ts") }],
	},
	define: { __dirname: '""' },
	css: {
		postcss: { plugins: [oldStylesOutsideOfNewUi] },
		// Bootstrap 5 uses them, and needs Sass 1
		preprocessorOptions: {
			scss: { silenceDeprecations: ["import", "global-builtin", "color-functions", "if-function"] },
		},
	},
	html: {
		// the license texts linked in the About dialog
		additionalAssetSources: {
			a: { srcAttributes: ["href"], filter: ({ value }) => value.startsWith("./") },
		},
	},
	server: {
		// main.js and .vscode/launch.json use this port
		port: 1234,
		strictPort: true,
		// node_modules is outside of the root
		fs: { allow: [import.meta.dirname] },
	},
	build: {
		outDir: path.join(import.meta.dirname, "dist"),
		emptyOutDir: true,
		// scripts/generateNotices.mjs reads the bundled packages from the source maps
		sourcemap: true,
		// small files stay files, too
		assetsInlineLimit: 0,
		modulePreload: false,
		chunkSizeWarningLimit: 4000,
		rolldownOptions: {
			output: {
				// src/website/.htaccess and scripts/generateNotices.mjs recognize the files by their hash: a dot and 8 hex digits
				hashCharacters: "hex",
				entryFileNames: "[name].[hash:8].js",
				chunkFileNames: "[name].[hash:8].js",
				assetFileNames: "[name].[hash:8][extname]",
			},
		},
	},
})
