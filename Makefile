.PHONY: check-harness test-backend check film film-capture film-plates film-render

BLENDER ?= /Applications/Blender.app/Contents/MacOS/Blender

check-harness:
	python3 scripts/check_harness.py

test-backend:
	cd backend && python -m unittest discover -s tests -v

check: check-harness test-backend
	cd dashboard && npm run lint && npm run build

# The README film (see film/README.md). `film-capture` needs the throwaway API, dashboard and token issuer running.
film-capture:
	python3 film/data/export_story.py
	node film/capture/capture-panels.mjs

film-plates:
	$(BLENDER) -b -P film/blender/build_scene.py -- --frames 0-345,630-750 --samples 32

film-render:
	cd film/remotion && npm run render
	python3 film/encode.py

film: film-plates film-render
