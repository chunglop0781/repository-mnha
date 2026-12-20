# Python match update
Supports literal numeric/string/True/False/None cases, alternatives with |, wildcard _, and guards. Subject is evaluated once. Sequence, mapping, class, capture and other patterns are not implemented; async/await remains unsupported. This is not a complete Python implementation. C/C++ engines unchanged in this update.

Run `DIFF_FILTER=python/match node test/differential/run.js` on Unix (requires python3). On Windows set DIFF_FILTER in the shell first. Full differential suite also requires gcc and g++; it may take several minutes. The filtered match tests and Python basic/extra tests were run successfully. Full differential run was interrupted before completion.
