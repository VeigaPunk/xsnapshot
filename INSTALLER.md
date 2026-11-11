# Installer release pin

`public/install.sh` is pinned to collector release **v1.1.0** of the official
repository `https://github.com/VeigaPunk/xsnapshot-pc` (MIT licensed):

| Item | Value |
|---|---|
| Release | https://github.com/VeigaPunk/xsnapshot-pc/releases/tag/v1.1.0 |
| `COLLECTOR_TAG` | `v1.1.0` (annotated tag object `0f031bac9f963b2e2bcda13d305720413c0263ac`) |
| `COLLECTOR_COMMIT` | `f85db15333a0e67cf62cd823112e81765cc30349` (the tag peels to it) |
| `bin/xsnapshot` blob | `bf0d4e1767d02d0dd4a655a73f854826ae9c9908` (unchanged from v1.0.0) |
| `lib/xsnapshot.py` blob | `dd6a9c019e106428f879bd2ceffbdc738a4ae36d` (unchanged from v1.0.0) |
| `bin/xsnapshot-repo` blob | `d1b665117ba578141892f109e370eb06c2af80ff` |
| `lib/xsnapshot_repo.py` blob | `a3be76bf95e9b46d77648649fbef5bdcfa0667bb` |
| `collector.version` | `1.0.0` (the collector files did not change, so a capture still reports 1.0.0) |
| Source package asset | `xsnapshot-pc-f85db15333a0.tar.gz`, SHA-256 `c639232ab3907769487cedb14c98bab03d26f4feb2b73fe96c56f71fbab2eef8` (code only, seven source files) |

The collector suite at this commit is 144 tests. The installer verifies the two
collector files it executes; it names `bin/xsnapshot-repo` but never runs it.

Both constants are literal values in the script. No environment variable can
override them, and the fail-closed guard still refuses to run if either is empty
or the commit is not 40 lowercase hex characters.

## Release evidence for v1.1.0 (2026-11-10)

The shipped `public/install.sh` was run once against the real release on the Arch
Linux workstation, without sudo, from an empty temporary directory with the default
`./xsnapshot-pc` and `./xsnapshot-data`: it cloned the tag, verified origin, tag,
commit, clean worktree and both collector blobs, collected (collector summary: 697
artifacts, 259 redactions) and exited 0. The checkout was at
`f85db15333a0e67cf62cd823112e81765cc30349` with `git status --porcelain` empty and
contained `bin/xsnapshot-repo`; the final message named it with the real paths.
`xsnapshot-repo` itself was not run. Git again printed `warning: refs/tags/v1.1.0
... is not a commit!` for the shallow annotated-tag clone before the installer's own
tag-to-commit check passed. The directory was deleted afterwards. The same-day
rerun, force, `validate` and piped-run checks of the v1.0.0 record below were not
repeated for this pin.

## Release evidence for v1.0.0 (2026-11-09, historical)

Before tagging v1.0.0, at its pinned commit: 92 collector unit tests passed; the seed
capture validated; a real capture on an Arch Linux workstation without sudo
collected 684 artifacts and validated; a same-day rerun was refused; `--force`
recaptured. `git ls-remote origin 'refs/tags/v1.0.0*'` confirmed that tag object
and the commit it peeled to. Its source package asset was
`xsnapshot-pc-022c6f91eaf0.tar.gz`, SHA-256
`80cd90db40af7af66023ab39c63cd218c235f1a00806ee3d2c15b76f41bd76a2` (code only,
built twice byte-identically); its MIT `LICENSE` SHA-256 was
`ad2f2fc73a22eb10554e7ccb02be4697bb934166ea6e45519740895d37e8b9cd`.

The shipped `public/install.sh` was then run against the real release on the same
Arch Linux host (Linux 7.2, Python 3.14.8, git 2.56.0), without sudo, with source
and state in private temporary directories:

- First run: cloned the tag, verified origin, tag, commit, clean worktree and both
  source blobs, then collected (collector summary: 694 artifacts, 256 redactions).
  Exit 0.
- Same-day rerun: reported the existing snapshot, did not collect again. Exit 0.
- `XSNAPSHOT_FORCE=1`: recollected. Exit 0.
- `bin/xsnapshot --root <state> validate <state>/snapshots/<date>`: valid
  (693 artifacts listed in the seal). Exit 0.
- The source checkout stayed clean: `git status --porcelain` printed 0 lines.
- Piped like a visitor (`cat install.sh | bash` from an empty directory) using the
  default `./xsnapshot-pc` and `./xsnapshot-data`: collected, exit 0; the capture
  validated.

The collector's `done:` line counts one more artifact than `validate` lists in the
seal; this was observed, not investigated. A shallow clone of an annotated tag
makes Git print `warning: refs/tags/v1.0.0 ... is not a commit!`; the installer's
own tag-to-commit check runs after that and passed.

## v1.0.0 verification limits (historical)

- The tag and commit are unsigned. The pin trusts GitHub's HTTPS origin and the
  exact commit hash, not a publisher signature.
- Only Arch Linux has been captured for real. Package inventory is
  Arch/pacman-specific, so other distributions get a partial inventory. Other
  distributions were not run.
- There is no macOS or Windows collector or installer.
- Importing these real captures into the website was not part of this check.

## Bumping the pin

Pin only a new, reviewed release tag in the official repository together with
the exact 40-character commit it peels to. Never pin a branch, `latest`, or an
unreviewed HEAD. For every bump, rerun the real-capture checks above on Linux
(first collection, same-day rerun, force recapture, `validate`, clean source
checkout, piped run), record the date and results here, and update the release
link on the landing page and in `README.md`.

## Optional private-repository command

Release v1.1.0 also ships `bin/xsnapshot-repo` and `lib/xsnapshot_repo.py`. The
installer only names this optional command; it never runs it. The collector still
uploads nothing.

`./xsnapshot-pc/bin/xsnapshot-repo init` makes `./xsnapshot-data` a git repository
with one commit per snapshot. With the GitHub CLI signed in, it creates a private
repository in the person's own GitHub account and pushes to it; without the CLI it
leaves a ready local repository and prints the commands to finish by hand. It
refuses a repository it can tell is public, never force-pushes, and refuses a
remote whose real push destination differs from the repository it checked.

`./xsnapshot-pc/bin/xsnapshot-repo update` captures again, commits and pushes;
`status` reports its state. The whole folder goes to GitHub, including the redacted
config copies, so an assistant working there can read the files themselves. GitHub
is a third party: the owner and anyone they invite can read it. The website is not
contacted, and a published link still carries only the map. After a reinstall or
on a new machine, clone the private repository as the snapshot folder, run `init`
there once to adopt it, then use `update` to carry on the same history.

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

Run `node --test test/installer.test.mjs` (also included in `npm test`). The
tests assert that the shipped script pins exactly `v1.1.0` to the
`COLLECTOR_COMMIT` value above, that the pin has no environment override, that the
final message names the optional private-repository command and that the installer
does not execute it, and that an empty or malformed pin fails closed. Other scenarios
patch the release constants only in an in-memory copy, create temporary synthetic Git
repositories and an inert collector, disable network Git protocols, and redirect
clone to that fixture; they never contact the network or the real repository.
They exercise lightweight/annotated tags, collection, rerun/force, wrong
origin/commit/tag, dirty files, Git status failure, partial captures, occupied
destinations, symlinks, hidden modifications to both source files, ignored shadow
modules, Python environment overrides, fsmonitor hooks, Git replacements/routing
and FIFO replacement. Passing them is not a substitute for the real-capture
checks above.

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

This is not a sandbox for a compromised host: Bash, Git, Python and installed
standard-library code must be trusted. Inventory subprocesses still inherit the
machine's configuration and need review.

Primary references reviewed 2026-11-07:
- https://git-scm.com/docs/git-update-index
- https://docs.python.org/3/using/cmdline.html#cmdoption-I
- https://docs.python.org/3/using/cmdline.html#cmdoption-S
