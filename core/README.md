# nodewipe-core

The core scanning, block calculation, and excision engine powering [nodewipe](https://github.com/KADHIRAVANEG/nodewipe).

## Overview
- **Parallel Directory Traversal**: High-speed multithreaded directory scanning with Rayon.
- **Physical Block Accounting**: Accurate cluster block disk usage calculation using `st_blocks * 512`.
- **39+ Artifact Kinds Across 25+ Ecosystems**: Detection for Node, Rust, Python, Go, Java, .NET, C/C++, AI/ML caches, mobile build outputs, and more.
- **Recoverable Cleanup**: OS trash by default. Archive mode uses copy-on-write snapshots where supported, with a compressed `.tar.gz` fallback.

## Usage
Add to your `Cargo.toml`:
```toml
[dependencies]
nodewipe-core = "1.0.1"
```

For full documentation, visit [github.com/KADHIRAVANEG/nodewipe](https://github.com/KADHIRAVANEG/nodewipe).
