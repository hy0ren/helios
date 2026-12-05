// The agents' file search, run by the brain inside the same read-only macOS sandbox as the Node worker
// (brain/src/harness/tools/worker.mjs) and held to its rules: grep (optionally filtered by a glob), glob, and project file name
// and content search.
// stdin: NUL-separated key/value pairs (kind, target, base, q, g for grep's glob; p for each protected folder, r for each read pattern).
// stdout: the worker's JSON. Exit 3 hands the request back to the Node worker, for anything this can't do the same way.
use regex::Regex;
use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::os::unix::fs::{MetadataExt, OpenOptionsExt};
use std::path::{Component, Path};
use std::process::ExitCode;

const FALLBACK: u8 = 3;
const READ_BUDGET: usize = 2_000_000;
const PROJECT_FILE_BYTES: u64 = 512 * 1024;
// Node streams files in 8 KiB reads and stops at the read that passes READ_BUDGET: lines that end before it still count.
const LAST_FULL_READ: usize = READ_BUDGET / 8192 * 8192;
const O_NOFOLLOW: i32 = 0x0100;
const O_NONBLOCK: i32 = 0x0004;

struct Fallback;

struct Rules {
    protected: Vec<String>,
    patterns: Vec<Regex>,
}

impl Rules {
    fn within(root: &str, path: &str) -> bool {
        path == root || path.len() > root.len() && path.starts_with(root) && path.as_bytes()[root.len()] == b'/'
    }
    fn allowed(&self, path: &str) -> bool {
        !self.patterns.iter().any(|p| p.is_match(path)) && !self.protected.iter().any(|root| Self::within(root, path))
    }
    /// The worker's safe(): the path and where it really lands both pass the rules.
    fn safe(&self, path: &str) -> Option<String> {
        if !self.allowed(path) {
            return None;
        }
        let real = fs::canonicalize(path).ok()?.into_os_string().into_string().ok()?;
        self.allowed(&real).then_some(real)
    }
}

/// A JavaScript RegExp (no flags) as a Rust regex with the same meaning, or None where they could differ.
fn translate(js: &str) -> Option<Regex> {
    let chars: Vec<char> = js.chars().collect();
    let mut out = String::new();
    let (mut i, mut class) = (0, false);
    while i < chars.len() {
        let c = chars[i];
        if c == '\\' {
            let next = *chars.get(i + 1)?;
            let ascii = match (next, class) {
                ('d', false) => "[0-9]",
                ('D', false) => "[^0-9]",
                ('w', false) => "[0-9A-Za-z_]",
                ('W', false) => "[^0-9A-Za-z_]",
                ('b', false) => "(?-u:\\b)",
                ('B', false) => "(?-u:\\B)",
                ('d', true) => "0-9",
                ('w', true) => "0-9A-Za-z_",
                _ => "",
            };
            if !ascii.is_empty() {
                out.push_str(ascii);
            } else if next.is_ascii_alphanumeric() && !"tnrfvsSx".contains(next) {
                return None; // \u, \p, \k, \c, \0, backreferences and class-only escapes read differently
            } else {
                out.push(c);
                out.push(next);
            }
            i += 2;
            continue;
        }
        if class {
            // Rust reads these inside a class as nested classes, POSIX classes and set operations; JavaScript as plain characters
            if c == '[' || matches!((c, chars.get(i + 1)), ('&', Some('&')) | ('-', Some('-')) | ('~', Some('~'))) {
                return None;
            }
            class = c != ']';
        } else if c == '{' && chars.get(i + 1) == Some(&',') {
            return None;
        } else if c == '[' {
            class = true;
            if chars.get(i + 1) == Some(&']') || chars.get(i + 1) == Some(&'^') && chars.get(i + 2) == Some(&']') {
                return None;
            }
        } else if c == '(' && chars.get(i + 1) == Some(&'?') {
            let named = chars.get(i + 2) == Some(&'<') && chars.get(i + 3).is_some_and(|c| c.is_alphabetic() || *c == '_');
            if chars.get(i + 2) != Some(&':') && !named {
                return None; // lookaround needs Node; inline flags are an error there
            }
        } else if c == '.' {
            out.push_str("[^\\n\\r\\u{2028}\\u{2029}]");
            i += 1;
            continue;
        }
        out.push(c);
        i += 1;
    }
    Regex::new(&out).ok()
}

fn utf16_len(s: &str) -> usize {
    s.chars().map(char::len_utf16).sum()
}

/// JSON.stringify of a string held as UTF-16 units, lone surrogates included.
fn json(units: &[u16], out: &mut Vec<u8>) {
    out.push(b'"');
    for c in char::decode_utf16(units.iter().copied()) {
        match c {
            Ok('"') => out.extend_from_slice(b"\\\""),
            Ok('\\') => out.extend_from_slice(b"\\\\"),
            Ok('\n') => out.extend_from_slice(b"\\n"),
            Ok('\r') => out.extend_from_slice(b"\\r"),
            Ok('\t') => out.extend_from_slice(b"\\t"),
            Ok('\u{8}') => out.extend_from_slice(b"\\b"),
            Ok('\u{c}') => out.extend_from_slice(b"\\f"),
            Ok(c) if (c as u32) < 0x20 => out.extend_from_slice(format!("\\u{:04x}", c as u32).as_bytes()),
            Ok(c) => out.extend_from_slice(c.encode_utf8(&mut [0; 4]).as_bytes()),
            Err(e) => out.extend_from_slice(format!("\\u{:04x}", e.unpaired_surrogate()).as_bytes()),
        }
    }
    out.push(b'"');
}

fn json_str(s: &str, out: &mut Vec<u8>) {
    json(&s.encode_utf16().collect::<Vec<_>>(), out);
}

/// Node's path.relative for two absolute, normalized paths.
fn relative(from: &str, to: &str) -> String {
    let a: Vec<Component> = Path::new(from).components().collect();
    let b: Vec<Component> = Path::new(to).components().collect();
    let common = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let mut parts: Vec<String> = vec!["..".into(); a.len() - common];
    parts.extend(b[common..].iter().map(|c| c.as_os_str().to_string_lossy().into_owned()));
    parts.join("/")
}

#[derive(Debug, PartialEq)]
enum Seg {
    Globstar,
    Literal(Vec<u16>),
    /// `*`, `?` and ASCII letters folded to lower case; `dot` when it starts with a literal `.`.
    Magic(Vec<Option<u16>>, bool),
}
const STAR: Option<u16> = None;
const ONE: Option<u16> = Some(u16::MAX);

/// Node's path.matchesGlob on macOS (minimatch: segments with `*` or `?` ignore ASCII case, plain ones don't; a leading dot
/// is matched only by a literal one; a trailing `**` needs a segment). None for anything else: brackets, extglobs, escapes,
/// `!`, nested or comma-less braces, ranges, `.` and `..`, empty segments, non-ASCII.
fn glob(pattern: &str) -> Option<Vec<Vec<Seg>>> {
    if pattern.is_empty() || !pattern.is_ascii() || pattern.contains(['[', ']', '\\', '(', ')']) || pattern.starts_with('!') || pattern.contains("${") {
        return None;
    }
    let mut alternatives = Vec::new();
    expand(pattern, &mut alternatives)?;
    alternatives.iter().map(|alt| {
        let segs: Option<Vec<Seg>> = alt.split('/').map(|seg| match seg {
            "" | "." | ".." => None,
            "**" => Some(Seg::Globstar),
            _ if seg.contains(['*', '?']) => Some(Seg::Magic(
                seg.bytes().map(|b| match b { b'*' => STAR, b'?' => ONE, b => Some(u16::from(b.to_ascii_lowercase())) }).collect(),
                seg.starts_with('.'),
            )),
            _ => Some(Seg::Literal(seg.encode_utf16().collect())),
        }).collect();
        segs.filter(|s| s.iter().filter(|x| **x == Seg::Globstar).count() <= 3)
    }).collect()
}

fn expand(pattern: &str, out: &mut Vec<String>) -> Option<()> {
    let Some(open) = pattern.find('{') else {
        if pattern.contains('}') || out.len() >= 256 { return None; }
        out.push(pattern.to_owned());
        return Some(());
    };
    let close = open + pattern[open..].find('}')?;
    let inner = &pattern[open + 1..close];
    if pattern[..open].contains('}') || inner.contains('{') || !inner.contains(',') || inner.contains("..") {
        return None;
    }
    for item in inner.split(',') {
        expand(&format!("{}{item}{}", &pattern[..open], &pattern[close + 1..]), out)?;
    }
    Some(())
}

fn matches(alternatives: &[Vec<Seg>], path: &str) -> bool {
    let units: Vec<u16> = path.encode_utf16().collect();
    let parts: Vec<&[u16]> = units.split(|&u| u == u16::from(b'/')).collect();
    !path.is_empty() && alternatives.iter().any(|segs| segments(segs, &parts))
}

fn segments(p: &[Seg], f: &[&[u16]]) -> bool {
    let dot = |s: &[u16]| s.first() == Some(&u16::from(b'.'));
    match p.first() {
        None => f.is_empty(),
        Some(Seg::Globstar) if p.len() == 1 => !f.is_empty() && !f.iter().any(|s| dot(s)),
        Some(Seg::Globstar) => (0..=f.len()).take_while(|&k| k == 0 || !dot(f[k - 1])).any(|k| segments(&p[1..], &f[k..])),
        Some(Seg::Literal(l)) => f.first().is_some_and(|s| s == l) && segments(&p[1..], &f[1..]),
        Some(Seg::Magic(toks, leading_dot)) => f.first().is_some_and(|s| {
            let special = **s == [46] || **s == [46, 46];
            (!dot(s) || *leading_dot && !special) && wildcard(toks, s)
        }) && segments(&p[1..], &f[1..]),
    }
}

/// `*` and `?` over UTF-16 units, as minimatch's regex without the u flag does.
fn wildcard(toks: &[Option<u16>], s: &[u16]) -> bool {
    let fold = |u: u16| if u < 128 { u16::from((u as u8).to_ascii_lowercase()) } else { u };
    let (mut t, mut i, mut star, mut mark) = (0, 0, None, 0);
    while i < s.len() {
        match toks.get(t) {
            Some(&STAR) => { star = Some(t); mark = i; t += 1; }
            Some(&ONE) => { t += 1; i += 1; }
            Some(&Some(c)) if c == fold(s[i]) => { t += 1; i += 1; }
            _ => match star {
                Some(st) => { t = st + 1; mark += 1; i = mark; }
                None => return false,
            },
        }
    }
    toks[t..].iter().all(|&x| x == STAR)
}

enum Grep {
    Done,
    Full,
    Failed(&'static str),
}

struct Grepper<'a> {
    rules: &'a Rules,
    /// None lists the files `filter` matches (the glob tool) instead of reading them.
    regex: Option<Regex>,
    filter: Option<Vec<Vec<Seg>>>,
    base: &'a str,
    output: Vec<Vec<u16>>,
    chars: usize,
    visited: usize,
}

impl Grepper<'_> {
    fn full(&self) -> bool {
        self.output.len() == 200 || self.chars > 1_000_000
    }

    fn visit(&mut self, file: &str) -> Result<Grep, Fallback> {
        let path = relative(self.base, file);
        if self.filter.as_ref().is_some_and(|f| !matches(f, &path)) {
            return Ok(Grep::Done);
        }
        if self.regex.is_some() {
            return self.file(file, &path);
        }
        self.output.push(path.encode_utf16().collect());
        Ok(if self.full() { Grep::Full } else { Grep::Done })
    }

    fn file(&mut self, file: &str, path: &str) -> Result<Grep, Fallback> {
        let mut data = Vec::new();
        File::open(file).and_then(|f| f.take(READ_BUDGET as u64 + 1).read_to_end(&mut data)).map_err(|_| Fallback)?;
        let over = data.len() > READ_BUDGET;
        let (mut start, mut n) = (0, 0);
        loop {
            let newline = data[start..].iter().position(|&b| b == b'\n').map(|i| start + i);
            if over && newline.is_none_or(|end| end >= LAST_FULL_READ) {
                return Ok(Grep::Failed("File exceeds 2000000-byte inspection budget"));
            }
            let end = newline.unwrap_or(data.len());
            if newline.is_none() && start == end {
                break;
            }
            let mut raw = &data[start..end];
            if newline.is_some() && raw.last() == Some(&b'\r') {
                raw = &raw[..raw.len() - 1];
            }
            n += 1;
            let mut units: Vec<u16> = String::from_utf8_lossy(raw).encode_utf16().collect();
            units.truncate(16_000);
            if units.contains(&0) {
                break;
            }
            let line = String::from_utf16_lossy(&units);
            if self.regex.as_ref().is_some_and(|r| r.is_match(&line)) {
                let mut row: Vec<u16> = format!("{path}:{n}: ").encode_utf16().collect();
                self.chars += units.len();
                row.extend(units);
                self.output.push(row);
            }
            if self.full() {
                return Ok(Grep::Full);
            }
            match newline {
                Some(end) => start = end + 1,
                None => break,
            }
        }
        Ok(Grep::Done)
    }

    /// The worker's walk(): depth first, names in byte order (Node's readdir sorts them), links skipped, 20,000 entries at most.
    fn walk(&mut self, dir: &str) -> Result<Grep, Fallback> {
        let mut entries = fs::read_dir(dir).map_err(|_| Fallback)?.collect::<Result<Vec<_>, _>>().map_err(|_| Fallback)?;
        entries.sort_by_key(fs::DirEntry::file_name);
        for entry in entries {
            self.visited += 1;
            if self.visited > 20_000 {
                return Ok(Grep::Failed("Directory inspection budget exceeded"));
            }
            let Some(name) = entry.file_name().to_str().map(str::to_owned) else { continue };
            let path = format!("{dir}/{name}");
            if self.rules.safe(&path).is_none() {
                continue;
            }
            let Ok(kind) = entry.file_type() else { continue };
            let step = if kind.is_dir() { self.walk(&path)? } else if kind.is_file() { self.visit(&path)? } else { Grep::Done };
            if !matches!(step, Grep::Done) {
                return Ok(step);
            }
        }
        Ok(Grep::Done)
    }
}

/// grep with `pattern` (a JS regex), files filtered by `filter` when given; or, with no pattern, the glob tool.
fn grep(rules: &Rules, target: &str, base: &str, pattern: Option<&str>, filter: Option<&str>) -> Result<Vec<u8>, Fallback> {
    let regex = pattern.map(|p| translate(p).ok_or(Fallback)).transpose()?;
    let filter = filter.map(|g| glob(g).ok_or(Fallback)).transpose()?;
    let mut g = Grepper { rules, regex, filter, base, output: Vec::new(), chars: 0, visited: 0 };
    let step = if fs::symlink_metadata(target).map_err(|_| Fallback)?.is_dir() { g.walk(target)? } else { g.visit(target)? };
    let mut out = Vec::new();
    if let Grep::Failed(message) = step {
        out.extend_from_slice(b"{\"ok\":false,\"output\":");
        json_str(message, &mut out);
    } else {
        out.extend_from_slice(b"{\"ok\":true,\"output\":");
        json(&g.output.join(&[u16::from(b'\n')][..]), &mut out);
    }
    out.push(b'}');
    Ok(out)
}

fn hidden_name(name: &str) -> bool {
    const EXCLUDED: [&str; 11] = [".git", ".helios", "node_modules", "vendor", "dist", "build", "coverage", ".next", ".cache", "__pycache__", ".venv"];
    name.chars().any(|c| c <= '\u{1f}' || ('\u{7f}'..='\u{9f}').contains(&c) || c == '\u{fffd}')
        || EXCLUDED.iter().any(|x| x.eq_ignore_ascii_case(name))
}

/// The worker's project search: names (`content` false) or lines, every match in walk order; the brain sorts and trims.
fn project(rules: &Rules, target: &str, base: &str, query: &str, content: bool) -> Result<Vec<u8>, Fallback> {
    if !Rules::within(base, target) || rules.safe(target).as_deref() != Some(target) {
        return Err(Fallback);
    }
    let (mut pending, mut found) = (vec![target.to_owned()], Vec::new());
    let (mut scanned, mut bytes, mut capped, mut stop) = (0usize, 0usize, false, false);
    while let (Some(dir), false) = (pending.pop(), stop) {
        if rules.safe(&dir).as_deref() != Some(dir.as_str()) {
            continue;
        }
        let Ok(entries) = fs::read_dir(&dir) else { continue };
        for entry in entries {
            let Ok(entry) = entry else { break };
            scanned += 1;
            if scanned > 10_000 {
                capped = true;
                stop = true;
                break;
            }
            let Some(name) = entry.file_name().to_str().map(str::to_owned) else { continue };
            if hidden_name(&name) {
                continue;
            }
            let child = format!("{dir}/{name}");
            if !rules.allowed(&child) {
                continue;
            }
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                if rules.safe(&child).as_deref() == Some(child.as_str()) {
                    pending.push(child);
                }
                continue;
            }
            if !kind.is_file() {
                continue;
            }
            let path = relative(base, &child);
            if utf16_len(&path) > 2048 || !content && !path.to_lowercase().contains(query) {
                continue;
            }
            let Ok(info) = fs::symlink_metadata(&child) else { continue };
            if !info.is_file() || info.nlink() != 1 || rules.safe(&child).as_deref() != Some(child.as_str()) {
                continue;
            }
            if !content {
                found.push((path, 0, String::new()));
                continue;
            }
            if info.len() > PROJECT_FILE_BYTES {
                capped = true;
                continue;
            }
            if bytes + info.len() as usize > 5_000_000 {
                capped = true;
                stop = true;
                break;
            }
            let Ok(file) = OpenOptions::new().read(true).custom_flags(O_NOFOLLOW | O_NONBLOCK).open(&child) else { continue };
            let Ok(stat) = file.metadata() else { continue };
            if !stat.is_file() || stat.nlink() != 1 || rules.safe(&child).as_deref() != Some(child.as_str()) {
                continue;
            }
            if stat.len() > PROJECT_FILE_BYTES {
                capped = true;
                continue;
            }
            let mut data = Vec::new();
            if file.take(stat.len() + 1).read_to_end(&mut data).is_err() {
                continue;
            }
            bytes += data.len();
            if data.len() as u64 > stat.len() {
                capped = true;
                continue;
            }
            if bytes > 5_000_000 {
                capped = true;
                stop = true;
                break;
            }
            if data.contains(&0) {
                continue;
            }
            let Ok(text) = String::from_utf8(data) else { continue };
            if rules.safe(&child).as_deref() != Some(child.as_str()) {
                continue;
            }
            for (i, line) in text.split('\n').enumerate() {
                let line = line.strip_suffix('\r').unwrap_or(line);
                if line.to_lowercase().contains(query) {
                    found.push((path.clone(), i + 1, line.to_owned()));
                }
                if found.len() > 20 {
                    capped = true;
                    stop = true;
                    break;
                }
            }
            if stop {
                break;
            }
        }
    }
    let mut out = Vec::new();
    out.extend_from_slice(if content { b"{\"matches\":[" } else { b"{\"paths\":[" });
    for (i, (path, line, text)) in found.iter().enumerate() {
        if i > 0 {
            out.push(b',');
        }
        if content {
            out.extend_from_slice(b"{\"path\":");
            json_str(path, &mut out);
            out.extend_from_slice(format!(",\"line\":{line},\"text\":").as_bytes());
            json_str(text, &mut out);
            out.push(b'}');
        } else {
            json_str(path, &mut out);
        }
    }
    out.extend_from_slice(format!("],\"capped\":{capped}}}").as_bytes());
    Ok(out)
}

fn run(request: &str) -> Result<Vec<u8>, Fallback> {
    let fields: Vec<&str> = request.split('\0').collect();
    let (mut kind, mut target, mut base, mut q, mut filter) = ("", "", "", "", None);
    let mut rules = Rules { protected: Vec::new(), patterns: Vec::new() };
    for pair in fields.chunks(2) {
        match pair {
            ["kind", v] => kind = v,
            ["target", v] => target = v,
            ["base", v] => base = v,
            ["q", v] => q = v,
            ["g", v] => filter = Some(*v),
            ["p", v] => rules.protected.push((*v).to_owned()),
            ["r", v] => rules.patterns.push(translate(v).ok_or(Fallback)?),
            [""] => {}
            _ => return Err(Fallback),
        }
    }
    if !Path::new(target).is_absolute() || !Path::new(base).is_absolute() || !rules.allowed(target) {
        return Err(Fallback);
    }
    match kind {
        "grep" => grep(&rules, target, base, Some(q), filter),
        "glob" => grep(&rules, target, base, None, Some(q)),
        "search" => project(&rules, target, base, q, false),
        "content-v2" => project(&rules, target, base, q, true),
        _ => Err(Fallback),
    }
}

fn main() -> ExitCode {
    let mut request = String::new();
    if io::stdin().take(3_000_001).read_to_string(&mut request).is_err() || request.len() > 3_000_000 {
        return ExitCode::from(FALLBACK);
    }
    match run(&request) {
        Ok(out) if io::stdout().write_all(&out).and_then(|()| io::stdout().flush()).is_ok() => ExitCode::SUCCESS,
        Ok(_) => ExitCode::from(1),
        Err(Fallback) => ExitCode::from(FALLBACK),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn globs_match_as_node_matches_glob_does() {
        // Each answer is Node's path.matchesGlob on macOS.
        for (path, pattern, want) in [("a/B.TS", "**/*.ts", true), ("A/b.ts", "a/*.ts", false), (".env", "*", false), (".env", ".*", true),
            ("a/.x/b.ts", "**/*.ts", false), ("a/.x/b.ts", "a/.x/*.ts", true), ("b.ts", "**/*.ts", true), ("a", "a/**", false),
            ("a/b", "a/**/b", true), ("a/b.ts", "{a/b,c}.ts", true), ("ab/c.ts", "a**/c.ts", true), ("x/a/b.ts", "***/*.ts", false),
            ("../x/a.ts", "**/*.ts", false), ("a.TS", "a.ts", false), ("\u{212A}.ts", "k*", false), ("😀", "?", false), ("😀", "??", true),
            ("..", ".*", false), ("a", "a{,b}", true), ("a/b", "a/**/**", true)] {
            assert_eq!(matches(&glob(pattern).unwrap(), path), want, "{path} {pattern}");
        }
        for pattern in ["", "[ab]", "!(a)", "a\\b", "{a}", "{a,{b,c}}", "a{1..3}", "./a", "a//b", "a/", "/a", "é*", "${a,b}"] {
            assert!(glob(pattern).is_none(), "{pattern}");
        }
    }

    #[test]
    fn translates_only_what_means_the_same() {
        let r = |p: &str| translate(p).map(|r| r.as_str().to_owned());
        assert_eq!(r(r"\d+\w"), Some("[0-9]+[0-9A-Za-z_]".into()));
        assert_eq!(r(r"[\d_]"), Some("[0-9_]".into()));
        assert_eq!(r("a.b"), Some(r"a[^\n\r\u{2028}\u{2029}]b".into()));
        for unsupported in [r"(?=x)", r"(?<!x)", r"(?i)x", r"(a)\1", r"\u{41}", r"\p{L}", r"[\D]", r"[]", r"[^]", r"\k<a>", r"\cA", "[[:alpha:]]", "[a&&b]", "[a--b]", "x{,3}"] {
            assert_eq!(r(unsupported), None, "{unsupported}");
        }
        assert!(translate(r"\d").unwrap().is_match("7") && !translate(r"\d").unwrap().is_match("٧"), "digits are ASCII, as in JavaScript");
        assert!(translate(r"(?<name>x)\.y").unwrap().is_match("x.y"));
    }

    #[test]
    fn json_matches_json_stringify() {
        let mut out = Vec::new();
        json(&[0x22, 0x5c, 0x0a, 0x01, 0xd83d, 0x61], &mut out);
        assert_eq!(String::from_utf8(out).unwrap(), r#""\"\\\n\u0001\ud83da""#);
    }

    #[test]
    fn relative_matches_node() {
        assert_eq!(relative("/a/b", "/a/b/c/d"), "c/d");
        assert_eq!(relative("/a/b", "/a/x"), "../x");
        assert_eq!(relative("/a/b", "/a/b"), "");
    }
}
