# Historical migration provenance (not executable seeds)

The two stage5b SQL exports are preserved byte-for-byte here, outside automatic migration/seed paths. They contain clinical assessment records linked to pre-existing user IDs; their provenance is not certified synthetic. Do not run them locally or use them as fixtures.

migration-map.json records original names, original SHA-256 hashes, new paths and reasons. Schema migrations have unique chronological versions. Stage 5 infrastructure precedes Stage 6 data transfer and the compatibility view. The September stage1/stage3 scripts now tolerate absent legacy invitation column aliases using composite-row JSON lookup.

This is a local fresh-install reconstruction. It must not be pushed to an existing hosted project. Its remote migration history has NOT been inspected or repaired. A future remote release requires independent schema/history inventory, an approved version mapping/baseline plan, and review of the explicit grants. Do not infer that file renames mean the cloud needs any SQL applied. Original bytes remain available via Git and the recorded hashes.
