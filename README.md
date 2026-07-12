# KonnyakuPreview

KonnyakuPreview is a VS Code extension for reading Markdown in Japanese without rewriting the original file.

It creates a translated preview copy of the current Markdown document and opens it with VS Code's normal Markdown preview.
The source Markdown stays untouched.

## What It Does

- Adds a dedicated Konnyaku Preview action for Markdown files.
- Generates a Japanese preview file such as `current.ja.preview.md`.
- Opens the generated file with VS Code's Markdown preview.
- Keeps the original `.md` file unchanged.

## Translation Behavior

- Natural-language prose is translated for reading.
- Markdown structure is preserved.
- Code, identifiers, commands, JSON keys, file paths, URLs, fenced code language names, and tag lists are protected from translation.
- Errors are shown through VS Code UI or logs.

## Status

Implementation status is not yet finalized.
