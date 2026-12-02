import { bash } from '#runtimes/bash';
import { bun } from '#runtimes/bun';
import { cargoScript } from '#runtimes/cargo-script';
import { cross } from '#runtimes/cross';
import { csharp } from '#runtimes/csharp';
import { deno } from '#runtimes/deno';
import { fsharp } from '#runtimes/fsharp';
import { go } from '#runtimes/go';
import { julia } from '#runtimes/julia';
import { kotlin } from '#runtimes/kotlin';
import { lua } from '#runtimes/lua';
import { msys2 } from '#runtimes/msys2';
import { node } from '#runtimes/node';
import { perl } from '#runtimes/perl';
import { php } from '#runtimes/php';
import { pwsh } from '#runtimes/pwsh';
import { python } from '#runtimes/python';
import { r } from '#runtimes/r';
import { ruby } from '#runtimes/ruby';
import { rustScript } from '#runtimes/rust-script';
import { swift } from '#runtimes/swift';
import { uvPython } from '#runtimes/uv-python';
import { vsCmd, vsPwsh } from '#runtimes/visual-studio';
import type { RuntimeAdapter } from '#types';

export const adapters: readonly RuntimeAdapter[] = [
	bash,
	msys2,
	pwsh,
	vsPwsh,
	vsCmd,

	// JavaScript family
	node,
	deno,
	bun,

	// Rust
	rustScript,
	cross,
	cargoScript,

	// Compiled-ish
	go,
	kotlin,
	swift,
	csharp,
	fsharp,

	// Scripting languages
	python,
	uvPython,
	ruby,
	perl,
	php,
	lua,
	julia,
	r,
];
