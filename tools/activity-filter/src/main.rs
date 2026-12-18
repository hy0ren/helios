use std::io::{self, BufRead, Write};

const HEADER: &[u8] = b"helios-activity-filter-v1";
const TRAILER: &[u8] = b"helios-activity-filter-end-v1";

#[derive(Clone, Copy)]
enum Mode {
    Activity,
    Jobs,
    Schedule,
    Team,
}

fn contains(row: &[u8], key: &[u8]) -> bool {
    row.windows(key.len()).any(|v| v == key)
}

// This is only a prefilter. A key can use JSON Unicode escapes or appear
// twice. Forward ambiguous lines and let the brain apply the exact predicate.
fn keep(row: &[u8], mode: Mode) -> bool {
    if row.contains(&b'\\') && contains(row, br"\u") {
        return true;
    }
    match mode {
        Mode::Jobs => contains(row, b"\"jobId\""),
        Mode::Schedule => contains(row, b"\"occurrence\""),
        Mode::Team => contains(row, b"\"team-run\""),
        Mode::Activity => {
            let marker = br#"{"type":"run","agent":"Helios","title":"Harness tool step","#;
            if let Some(tail) = row.strip_prefix(marker) {
                return [
                    b"\"jobId\"".as_slice(),
                    b"\"type\"",
                    b"\"agent\"",
                    b"\"title\"",
                ]
                .iter()
                .any(|key| contains(tail, key));
            }
            if let Some(tail) = row.strip_prefix(br#"{"type":"notify.read","#) {
                return contains(tail, b"\"type\"");
            }
            true
        }
    }
}

fn filter(
    mut input: impl BufRead,
    mut output: impl Write,
    mode: Mode,
    framed: bool,
) -> io::Result<()> {
    if framed {
        output.write_all(HEADER)?;
        output.write_all(b"\n")?;
    }
    let mut line = Vec::new();
    loop {
        line.clear();
        if input.read_until(b'\n', &mut line)? == 0 {
            break;
        }
        let terminated = line.ends_with(b"\n");
        let row = line.strip_suffix(b"\n").unwrap_or(&line);
        if framed && (row == HEADER || row == TRAILER) {
            continue;
        }
        if keep(&line, mode) {
            output.write_all(&line)?;
            if framed && !terminated {
                output.write_all(b"\n")?;
            }
        }
    }
    if framed {
        output.write_all(TRAILER)?;
        output.write_all(b"\n")?;
    }
    output.flush()
}

fn main() -> io::Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let out = io::BufWriter::new(io::stdout().lock());
    let (mode, framed) = match args.as_slice() {
        [] => (Mode::Activity, false),
        [flag, name] if flag == "--stream-v1" => {
            let mode = match name.as_str() {
                "jobs" => Mode::Jobs,
                "schedule" => Mode::Schedule,
                "team" => Mode::Team,
                "activity" => Mode::Activity,
                _ => std::process::exit(3),
            };
            (mode, true)
        }
        _ => std::process::exit(3),
    };
    filter(io::stdin().lock(), out, mode, framed)
}

#[test]
fn stream_modes_preserve_escaped_keys_and_order() {
    let input = br#"{"type":"run","agent":"Helios","title":"Harness tool step","outcome":"done"}
{"type":"run","jobId":"a"}
{"type":"notify.read","type":"team-run"}
{"type":"run","jobId":"b","occurrence":"c"}
{"job\u0049d":"escaped"}"#;
    for (mode, selected) in [
        (Mode::Activity, vec![1, 2, 3, 4]),
        (Mode::Jobs, vec![1, 3, 4]),
        (Mode::Schedule, vec![3, 4]),
        (Mode::Team, vec![2, 4]),
    ] {
        let mut out = Vec::new();
        filter(&input[..], &mut out, mode, false).unwrap();
        let lines: Vec<_> = input.split_inclusive(|b| *b == b'\n').collect();
        assert_eq!(
            out,
            selected
                .iter()
                .map(|i| lines[*i])
                .collect::<Vec<_>>()
                .concat()
        );
    }
}
#[test]
fn keeps_jobs_and_unrecognized_lines_in_order() {
    let mut out = Vec::new();
    let input = br#"{"type":"notify.read","ids":[]}
{"type":"run","agent":"Helios","title":"Harness tool step","outcome":"done"}
{"type":"run","agent":"Helios","title":"Harness tool step","jobId":"abc"}
{"type":"approval"}
other"#;
    filter(&input[..], &mut out, Mode::Activity, false).unwrap();
    assert_eq!(
        out,
        br#"{"type":"run","agent":"Helios","title":"Harness tool step","jobId":"abc"}
{"type":"approval"}
other"#
    );
}
