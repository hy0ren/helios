// The folder picker's index: every folder under home, walked a level at a time with many directories read at once.
//   helios-folder-index <home> [--skip <folder>]... [--limit <n>]
// Prints {"truncated":bool,"folders":[[path,real],...]} in breadth-first order, children sorted by name.
// `path` keeps link names as reached from <home>; `real` is where it lands. A folder reached again through
// another link is listed under that name too but not walked twice. Links are followed only inside home.
// The brain filters every result through its own rules again; this binary only has to be fast.
use std::collections::HashSet;
use std::fs;
use std::io::{self, BufWriter, Write};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

#[derive(Debug, Clone, PartialEq)]
struct Entry {
    path: PathBuf,
    real: PathBuf,
}

fn key(path: &Path) -> String {
    let s = path.to_string_lossy();
    if cfg!(target_os = "macos") { s.to_lowercase() } else { s.into_owned() }
}

/// Whether `path` is `folder` or inside it, case-insensitively on macOS like its file system.
fn inside(folder: &Path, path: &Path) -> bool {
    Path::new(&key(path)).starts_with(key(folder))
}

fn children(dir: &Path, real: &Path, root: &Path, skip: &[PathBuf]) -> Vec<Entry> {
    let Ok(read) = fs::read_dir(real) else { return Vec::new() };
    let mut out = Vec::new();
    for entry in read.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        if name.starts_with('.') || name.chars().any(char::is_control) || name == "node_modules" || real == root && name == "Library" {
            continue;
        }
        let Ok(kind) = entry.file_type() else { continue };
        let target = if kind.is_dir() {
            real.join(name)
        } else if kind.is_symlink() {
            match fs::canonicalize(real.join(name)) {
                Ok(target) if target.is_dir() => target,
                _ => continue,
            }
        } else {
            continue;
        };
        if !inside(root, &target) || skip.iter().any(|s| inside(s, &target)) {
            continue;
        }
        out.push(Entry { path: dir.join(name), real: target });
    }
    // Close to the picker's localeCompare: case-insensitive first, so links named like GitHub come before GitHub.nosync.
    out.sort_by_cached_key(|e| {
        let name = e.path.file_name().unwrap_or_default().to_string_lossy().into_owned();
        (name.to_lowercase(), name)
    });
    out
}

/// Reads every folder of one level at once: the walk waits on the disk (and iCloud), not the CPU.
fn level(queue: &[Entry], root: &Path, skip: &[PathBuf]) -> Vec<Vec<Entry>> {
    let workers = thread::available_parallelism().map_or(4, |n| n.get() * 4).min(32).min(queue.len().max(1));
    let next = AtomicUsize::new(0);
    let mut results: Vec<Vec<Entry>> = vec![Vec::new(); queue.len()];
    let parts: Vec<Vec<(usize, Vec<Entry>)>> = thread::scope(|scope| {
        let handles: Vec<_> = (0..workers)
            .map(|_| {
                scope.spawn(|| {
                    let mut mine = Vec::new();
                    loop {
                        let i = next.fetch_add(1, Ordering::Relaxed);
                        let Some(dir) = queue.get(i) else { break };
                        mine.push((i, children(&dir.path, &dir.real, root, skip)));
                    }
                    mine
                })
            })
            .collect();
        handles.into_iter().map(|h| h.join().unwrap_or_default()).collect()
    });
    for (i, kids) in parts.into_iter().flatten() {
        results[i] = kids;
    }
    results
}

fn index(home: &Path, skip: &[PathBuf], limit: usize) -> io::Result<(Vec<Entry>, bool)> {
    let root = fs::canonicalize(home)?;
    let skip: Vec<PathBuf> = skip.iter().map(|s| fs::canonicalize(s).unwrap_or_else(|_| s.clone())).collect();
    let mut seen = HashSet::from([key(&root)]);
    let mut queue = vec![Entry { path: home.to_path_buf(), real: root.clone() }];
    let mut found = Vec::new();
    while !queue.is_empty() {
        let mut next = Vec::new();
        for child in level(&queue, &root, &skip).into_iter().flatten() {
            if found.len() >= limit {
                return Ok((found, true));
            }
            if seen.insert(key(&child.real)) {
                next.push(child.clone());
            }
            found.push(child);
        }
        queue = next;
    }
    Ok((found, false))
}

fn json(s: &Path, out: &mut impl Write) -> io::Result<()> {
    out.write_all(b"\"")?;
    for c in s.to_string_lossy().chars() {
        match c {
            '"' => out.write_all(b"\\\"")?,
            '\\' => out.write_all(b"\\\\")?,
            c if c.is_control() => write!(out, "\\u{:04x}", c as u32)?,
            c => write!(out, "{c}")?,
        }
    }
    out.write_all(b"\"")
}

fn main() -> ExitCode {
    let mut args = std::env::args_os().skip(1);
    let Some(home) = args.next().map(PathBuf::from).filter(|h| h.is_absolute()) else {
        eprintln!("usage: helios-folder-index <home> [--skip <folder>]... [--limit <n>]");
        return ExitCode::from(2);
    };
    let (mut skip, mut limit) = (Vec::new(), 1_000_000);
    while let Some(flag) = args.next() {
        match (flag.to_str(), args.next()) {
            (Some("--skip"), Some(dir)) => skip.push(PathBuf::from(dir)),
            (Some("--limit"), Some(n)) if n.to_str().and_then(|n| n.parse::<usize>().ok()).is_some() => {
                limit = n.to_str().and_then(|n| n.parse().ok()).unwrap_or(limit)
            }
            _ => {
                eprintln!("helios-folder-index: unexpected argument {flag:?}");
                return ExitCode::from(2);
            }
        }
    }
    let (found, truncated) = match index(&home, &skip, limit) {
        Ok(result) => result,
        Err(error) => {
            eprintln!("helios-folder-index: {error}");
            return ExitCode::from(1);
        }
    };
    let mut out = BufWriter::new(io::stdout().lock());
    let written = (|| -> io::Result<()> {
        write!(out, "{{\"truncated\":{truncated},\"folders\":[")?;
        for (i, e) in found.iter().enumerate() {
            out.write_all(if i == 0 { b"[" } else { b",[" })?;
            json(&e.path, &mut out)?;
            out.write_all(b",")?;
            json(&e.real, &mut out)?;
            out.write_all(b"]")?;
        }
        out.write_all(b"]}\n")?;
        out.flush()
    })();
    if written.is_err() { ExitCode::from(1) } else { ExitCode::SUCCESS }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::unix::fs::symlink;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("helios-folder-index-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        fs::canonicalize(dir).unwrap()
    }

    #[test]
    fn walks_home_keeps_link_names_and_skips_what_the_picker_hides() {
        let home = temp("home");
        let outside = temp("outside");
        for dir in ["Helios", "Library/Application Support/Helios", "Documents/GitHub.nosync/helios/src", "Documents/Notes",
            ".ssh/keys", "Documents/node_modules/pkg"] {
            fs::create_dir_all(home.join(dir)).unwrap();
        }
        fs::write(home.join("Documents/file.txt"), "").unwrap();
        symlink(home.join("Documents/GitHub.nosync"), home.join("Documents/GitHub")).unwrap();
        symlink(home.join("Documents/GitHub.nosync/helios"), home.join("Documents/alias")).unwrap();
        symlink(&outside, home.join("Documents/escape")).unwrap();
        symlink(home.join("Helios"), home.join("Documents/vault-link")).unwrap();

        let (found, truncated) = index(&home, &[home.join("Helios")], 100).unwrap();
        let rel = |p: &Path| p.strip_prefix(&home).unwrap().to_string_lossy().into_owned();
        let paths: Vec<String> = found.iter().map(|e| rel(&e.path)).collect();
        assert!(!truncated);
        assert_eq!(paths, [
            "Documents",
            "Documents/alias", "Documents/GitHub", "Documents/GitHub.nosync", "Documents/Notes",
            // helios is first reached through alias, so its contents are walked under that name, as the picker's own walk does
            "Documents/alias/src", "Documents/GitHub/helios",
        ]);
        let github = &found[2];
        assert_eq!(rel(&github.real), "Documents/GitHub.nosync", "a link keeps its own name and records where it lands");
        assert_eq!(rel(&found[1].real), "Documents/GitHub.nosync/helios");

        let (cut, truncated) = index(&home, &[home.join("Helios")], 3).unwrap();
        assert!(truncated);
        assert_eq!(cut.len(), 3);
        let _ = fs::remove_dir_all(&home);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn json_escapes_quotes_and_backslashes() {
        let mut out = Vec::new();
        json(Path::new("/a\"b\\c"), &mut out).unwrap();
        assert_eq!(String::from_utf8(out).unwrap(), r#""/a\"b\\c""#);
    }
}
