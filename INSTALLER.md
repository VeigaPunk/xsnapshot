# Installer release gate

`public/install.sh` remains deliberately unavailable: both release constants are
empty. No environment override enables it. The collector releases check recorded
in `IMPLEMENTATION.md` on 2026-11-07 found no published release. This installer work does not
create a release/tag and is not approval to distribute it. Collector readiness
is tracked separately in https://github.com/VeigaPunk/xsnapshot-pc/pull/1 .

Before enabling distribution, a reviewer must record:

1. An existing, legitimate release URL and exact tag in the official
   `VeigaPunk/xsnapshot-pc` repository, plus the independently verified full
   40-character commit to which that tag resolves (peel annotated tags).
2. Review of that exact commit, including `bin/xsnapshot`, Python dependencies,
   its output location/date convention, support for a separate --root state directory, and
   whether `collect --force` may overwrite existing captures. Do not replace the
   pin with a branch, `latest`, or an unreviewed current HEAD.
3. Linux verification of that exact pin: first collection, same-day rerun,
   deliberate force recapture, failure recovery, and full-folder import into the
   website. Verify the output schema, report, artifact seal and privacy behavior.
4. Separate approval for release/distribution and the existing deployment gates.

## Local behavior

New destinations are cloned from the fixed official origin. Both new and existing
checkouts must match that origin, exact commit and tag, and have a clean worktree.
Any failed Git verification aborts; there is no pull, reset, cleanup or automatic
repair of an existing directory. Symlink destinations are refused. A non-repository
path is left alone; choose a new nonexistent `XSNAPSHOT_DIR` instead.

Same-day reruns do not execute the collector when JSON, report and artifact seal
are present. Partial captures stop with preservation guidance. These presence
checks are not integrity validation; the website and collector validation still
need to check the capture. `XSNAPSHOT_FORCE=1` deliberately invokes `collect
--force`, subject to the same release/worktree checks. Generated snapshots use a separate state directory through the collector global
`--root` option. Source defaults to `./xsnapshot-pc`; state defaults to
`./xsnapshot-data`. Override them with `XSNAPSHOT_DIR` and
`XSNAPSHOT_STATE_DIR`. Neither directory may contain the other. Symlink state,
snapshot container and dated capture destinations are refused. New capture
files use umask 077; existing permissions are not changed. Source verification
is never weakened and no ignore files are changed. The existing collector repo
intentionally tracks its captures, so collecting inside source would make a
second installer run dirty.

Only a complete snapshot folder can proceed to publishing after local integrity
and privacy review. A JSON-only import is a local preview. No installer step
uploads a snapshot.

## Offline verification

Run `node --test test/installer.test.mjs` (also included in `npm test`). The tests
patch release constants only in an in-memory copy, create temporary synthetic Git
repositories and an inert collector, disable network Git protocols, and redirect
clone to that fixture. They exercise lightweight/annotated tags, collection,
rerun/force, wrong origin/commit/tag, dirty files, Git status failure, partial
captures, occupied destinations and symlinks. No real collector is run and no
machine configuration is captured. Passing these tests does not satisfy the
release evidence or real Linux collector checks above.

## Release evidence still needed

No tags/releases or license file existed in the collector main at the
2026-11-07 audit. Do not invent a tag, select a distribution license for the owner,
or treat an unsigned commit's checksum as a publisher signature. Collector PR #1
adds portable synthetic validation and safe recapture boundaries. Those tests
are not a real machine capture. Before any release, record the authorized source
commit, code-only package contents, checksum/provenance, distribution permission,
and a reviewed Linux capture/import result. Never bundle the repository's
existing workstation captures or personal inventory README into a generic release.


## Verify executable bytes, not index hints

A clean Git status alone is not proof that files match a commit: assume-unchanged
and skip-worktree flags can hide modifications, and ignored files can shadow
Python imports. Before any collection, the installer now independently compares
both `bin/xsnapshot` and `lib/xsnapshot.py` with the regular Git blobs in the
pinned commit. It bounds each source file to 1 MiB, opens paths through held
non-symlink directory descriptors, rejects non-regular files, and executes the
already-verified Python bytes rather than reopening a mutable worktree path.

Python 3.10 or newer is checked before cloning. The bootstrap and collector entry
point use `python3 -I -S`: no current-directory/PYTHONPATH/user-site injection and
no automatic site initialization. The Bash wrapper is verified but not executed;
the pinned standalone Python entry point receives the same `--root ... collect`
arguments. Each future release must be reviewed for compatibility with this
stdlib-only entry point. Existing manual wrapper invocations are outside this
installer protection.

Git verification disables hooks and fsmonitor, ignores caller Git routing/config
overrides and replacement objects, and does not use user/system clone filters or
templates. Clone transport is restricted to HTTPS at the fixed official URL.
Subsequent object reads disable all Git transport protocols, including lazy
fetch. These are process-local controls, not changes to saved Git configuration.
The source checkout and ignored files are not cleaned, reset or repaired.

Offline tests cover hidden modifications to both source files, ignored shadow
modules, Python environment overrides, fsmonitor hooks, Git replacements/routing,
symlink files/directories and FIFO replacement. They execute only an inert fixture
collector and disable external Git transports. The actual collector source blob
`158a4202225756183a9ff21e14c91446aaf206ef` from readiness commit
`a89c52a3c47b074cfb568340206e614823fb3c26` was also checked with isolated `--help`:
startup and argument parsing worked without creating a capture. That is not a
real Linux capture or full isolated execution of its inventory commands.

This is not a sandbox for a compromised host: Bash, Git, Python and installed
standard-library code must be trusted. Inventory subprocesses still inherit the
machine's configuration and need review. A real capture/import of the approved
release remains mandatory before enabling the still-empty release pins.

Primary references reviewed 2026-11-07:
- https://git-scm.com/docs/git-update-index
- https://docs.python.org/3/using/cmdline.html#cmdoption-I
- https://docs.python.org/3/using/cmdline.html#cmdoption-S
