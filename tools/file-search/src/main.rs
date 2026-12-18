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
fn translate(js: &str, allow_bmp_escapes: bool, bracket_filter: bool) -> Option<(Regex, bool)> {
    let chars: Vec<char> = js.chars().collect();
    let mut out = String::new();
    let (mut i, mut class) = (0, false);
    let (mut bmp_escapes, mut ambiguous) = (false, false);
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
            if matches!(next, 's' | 'S')
                || !class && matches!(next, 'b' | 'B') && starts_repetition(&chars[i + 2..])
                || class && matches!(next, 'd' | 'w')
                    && (i.checked_sub(1).is_some_and(|j| chars[j] == '-') || chars.get(i + 2) == Some(&'-'))
                || next == 'x' && !chars.get(i + 2..i + 4).is_some_and(|hex| hex.iter().all(char::is_ascii_hexdigit))
            {
                ambiguous = true;
            }
            if next == 'u' && allow_bmp_escapes {
                let digits = chars.get(i + 2..i + 6)?;
                let value = digits.iter().try_fold(0, |value, c| Some(value * 16 + c.to_digit(16)?))?;
                char::from_u32(value)?;
                out.push_str(&format!(r"\x{{{value:x}}}"));
                bmp_escapes = true;
                i += 6;
                continue;
            } else if !ascii.is_empty() {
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
        } else if c == '{' {
            if chars.get(i + 1) == Some(&',') {
                return None;
            }
            if let Some(end) = repeat_end(&chars[i..]) {
                ambiguous |= repeated(&chars[i + end + 1..]);
                out.extend(&chars[i..=i + end]);
                i += end + 1;
                continue;
            }
            ambiguous = true;
        } else if c == '}' {
            ambiguous = true;
        } else if matches!(c, '*' | '+' | '?') {
            ambiguous |= repeated(&chars[i + 1..]);
        } else if matches!(c, '^' | '$') {
            ambiguous |= starts_repetition(&chars[i + 1..]);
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
    // Keep the new routes off syntax that the engines can interpret differently.
    if (bmp_escapes || bracket_filter) && ambiguous {
        return None;
    }
    let needs_bmp_text = bmp_escapes || bracket_filter && js.contains(['.', '?', '*', '+', '(', '[', '{', '\\', '|']);
    Some((Regex::new(&out).ok()?, needs_bmp_text))
}

fn repeated(chars: &[char]) -> bool {
    starts_repetition(chars.strip_prefix(&['?']).unwrap_or(chars))
}

fn starts_repetition(chars: &[char]) -> bool {
    matches!(chars.first(), Some('*' | '+' | '?'))
        || chars.first() == Some(&'{') && repeat_end(chars).is_some()
}

fn repeat_end(chars: &[char]) -> Option<usize> {
    let min = chars[1..].iter().take_while(|c| c.is_ascii_digit()).count();
    if min == 0 {
        return None;
    }
    let mut end = min + 1;
    if chars.get(end) == Some(&',') {
        end += 1 + chars[end + 1..].iter().take_while(|c| c.is_ascii_digit()).count();
    }
    (chars.get(end) == Some(&'}')).then_some(end)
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
    Magic(Vec<Token>, bool),
}

#[derive(Debug, PartialEq)]
enum Token {
    Star,
    Any,
    Literal(u8),
    Class { set: u128, negated: bool },
}

/// Node's path.matchesGlob on macOS: segments that require regex matching ignore ASCII case, while literal ones don't.
/// A leading dot needs a literal dot. A trailing globstar needs a segment.
fn glob(pattern: &str) -> Option<Vec<Vec<Seg>>> {
    if pattern.is_empty() || !pattern.is_ascii() || pattern.contains(['\\', '(', ')']) || pattern.starts_with('!') || pattern.contains("${") {
        return None;
    }
    let mut alternatives = Vec::new();
    expand(pattern, &mut alternatives)?;
    alternatives.iter().map(|alt| {
        let segs: Option<Vec<Seg>> = alt.split('/').map(|seg| match seg {
            "" | "." | ".." => None,
            "**" => Some(Seg::Globstar),
            _ => glob_segment(seg.as_bytes()),
        }).collect();
        segs.filter(|s| s.iter().filter(|x| **x == Seg::Globstar).count() <= 3)
    }).collect()
}

fn glob_segment(mut segment: &[u8]) -> Option<Seg> {
    let mut tokens = Vec::new();
    while let Some((&first, rest)) = segment.split_first() {
        segment = rest;
        tokens.push(match first {
            b'*' => Token::Star,
            b'?' => Token::Any,
            b']' => return None,
            b'[' => {
                let close = rest.iter().position(|&b| b == b']')?;
                segment = &rest[close + 1..];
                glob_class(&rest[..close])?
            }
            literal => Token::Literal(literal),
        });
    }
    let literal: Option<Vec<u16>> = tokens.iter().map(|token| match token {
        Token::Literal(b) => Some(u16::from(*b)),
        _ => None,
    }).collect();
    Some(match literal {
        Some(units) => Seg::Literal(units),
        None => {
            let leading_dot = tokens.first() == Some(&Token::Literal(b'.'));
            Seg::Magic(tokens, leading_dot)
        }
    })
}

fn glob_class(mut items: &[u8]) -> Option<Token> {
    let negated = items.starts_with(b"!") || items.starts_with(b"^");
    if negated {
        items = &items[1..];
    }
    if items.is_empty() || !items.iter().all(|b| b.is_ascii_alphanumeric() || b"._-".contains(b)) {
        return None;
    }
    let literal = match items {
        [one] => Some(*one),
        [first, b'-', last] if first == last && first.is_ascii_alphanumeric() => Some(*first),
        _ => None,
    };
    // Minimatch turns a positive singleton into a literal. A list such as [aa] remains a regex.
    if let (false, Some(one)) = (negated, literal) {
        return Some(Token::Literal(one));
    }
    let mut set = 0u128;
    while let Some((&first, rest)) = items.split_first() {
        if let [b'-', last, tail @ ..] = rest {
            let same_group = first.is_ascii_digit() && last.is_ascii_digit()
                || first.is_ascii_lowercase() && last.is_ascii_lowercase()
                || first.is_ascii_uppercase() && last.is_ascii_uppercase();
            if !same_group || first > *last {
                return None;
            }
            for b in first..=*last {
                set |= 1u128 << b;
            }
            items = tail;
        } else {
            set |= 1u128 << first;
            items = rest;
        }
    }
    Some(Token::Class { set, negated })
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
fn wildcard(toks: &[Token], s: &[u16]) -> bool {
    let (mut t, mut i, mut star, mut mark) = (0, 0, None, 0);
    while i < s.len() {
        match toks.get(t) {
            Some(Token::Star) => { star = Some(t); mark = i; t += 1; }
            Some(Token::Any) => { t += 1; i += 1; }
            Some(Token::Literal(c)) if s[i] < 128 && c.eq_ignore_ascii_case(&(s[i] as u8)) => { t += 1; i += 1; }
            Some(Token::Class { set, negated }) if class_matches(*set, *negated, s[i]) => { t += 1; i += 1; }
            _ => match star {
                Some(st) => { t = st + 1; mark += 1; i = mark; }
                None => return false,
            },
        }
    }
    toks[t..].iter().all(|x| *x == Token::Star)
}

fn class_matches(set: u128, negated: bool, unit: u16) -> bool {
    let member = unit < 128 && {
        let b = unit as u8;
        set & ((1u128 << b.to_ascii_lowercase()) | (1u128 << b.to_ascii_uppercase())) != 0
    };
    member != negated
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
    needs_bmp_text: bool,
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
            if self.needs_bmp_text && units.iter().any(|u| (0xd800..=0xdfff).contains(u)) {
                return Err(Fallback); // JS regexes consume UTF-16 code units, including lone surrogates.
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
    let bracket_filter = filter.is_some_and(|filter| filter.contains('['));
    let (regex, needs_bmp_text) = match pattern {
        Some(p) => {
            let (regex, needs_bmp_text) = translate(p, true, bracket_filter).ok_or(Fallback)?;
            (Some(regex), needs_bmp_text)
        }
        None => (None, false),
    };
    let filter = filter.map(|g| glob(g).ok_or(Fallback)).transpose()?;
    let mut g = Grepper { rules, regex, needs_bmp_text, filter, base, output: Vec::new(), chars: 0, visited: 0 };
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
            ["r", v] => rules.patterns.push(translate(v, false, false).ok_or(Fallback)?.0),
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
        for (path, pattern, want) in [
            ("A/B.TXT", "[ab]/[a-z].txt", true),
            ("A/b.txt", "[a]/[a-z].txt", false),
            ("a/B.TXT", "[a-a]/[a-z].txt", true),
            ("file-2.ts", "file-[1-3].ts", true),
            ("file-4.ts", "file-[1-3].ts", false),
            ("A.ts", "[!a].ts", false),
            ("B.TS", "[^a].ts", true),
            (".x", "[.a]?", false),
            (".x", "[.]?", true),
            (".a", ".[ab]", true),
            ("file--.ts", "file-[-a].ts", true),
        ] {
            assert_eq!(matches(&glob(pattern).unwrap(), path), want, "{path} {pattern}");
        }
        for pattern in ["", "[!", "[z-a]", "[é]", "[[:alpha:]]", "!(a)", "a\\b", "{a}", "{a,{b,c}}", "a{1..3}", "./a", "a//b", "a/", "/a", "é*", "${a,b}"] {
            assert!(glob(pattern).is_none(), "{pattern}");
        }
    }

    #[test]
    fn translates_only_what_means_the_same() {
        let r = |p: &str| translate(p, true, false).map(|(r, _)| r.as_str().to_owned());
        assert_eq!(r(r"\d+\w"), Some("[0-9]+[0-9A-Za-z_]".into()));
        assert_eq!(r(r"[\d_]"), Some("[0-9_]".into()));
        assert_eq!(r("a.b"), Some(r"a[^\n\r\u{2028}\u{2029}]b".into()));
        for unsupported in [r"(?=x)", r"(?<!x)", r"(?i)x", r"(a)\1", r"\u{41}", r"\p{L}", r"[\D]", r"[]", r"[^]", r"\k<a>", r"\cA", "[[:alpha:]]", "[a&&b]", "[a--b]", "x{,3}"] {
            assert_eq!(r(unsupported), None, "{unsupported}");
        }
        let regex = |p: &str| translate(p, true, false).unwrap().0;
        assert!(regex(r"\d").is_match("7") && !regex(r"\d").is_match("٧"), "digits are ASCII, as in JavaScript");
        assert!(regex(r"(?<name>x)\.y").is_match("x.y"));
        assert!(regex(r"caf\u00e9").is_match("café"));
        assert!(regex(r"\u002e").is_match("."));
        assert!(!regex(r"\u002e").is_match("a"));
        assert!(regex(r"[\u0041-\u005a]").is_match("Z"));
        assert!(regex(r"^\u0061{2,3}$").is_match("aa"));
        assert!(regex(r"^\u0061+?$").is_match("aa"));
        for unsupported in [r"\ud83d", r"[\u0021-\d]", r"[\w-\u0021]", r"\u0041\s", r"\u0041\S",
            r"\u0041\x{ff}", r"\u0061{ 1 }", r"\u0061{1, 2}", r"\u0061++", r"\u0061**", r"\u0061{2}*",
            r"\u0061*?{2}", r"\u0061\b*", r"\u0061$+"] {
            assert!(translate(unsupported, true, false).is_none(), "{unsupported}");
        }
        assert!(translate(r"\u0041", false, false).is_none());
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
