.phony: build
build: dist-package

dist-package:
	pnpm exec vite build

dist-dts:
	# Keep TypeScript 6 until TypeScript 7 preserves JSDoc private declarations.
	pnpm --package=typescript@6.0.3 dlx tsc --project tsconfig.types.json
	mv @types/index.d.ts @types/winkblue.d.mts
