use std::io::{self, BufRead, Write};

// Skip only known UI bookkeeping and redundant tool markers. Forward unfamiliar
// encodings to the brain, which still parses and validates every candidate.
fn keep(row: &[u8]) -> bool {
    !(row.starts_with(br#"{"type":"notify.read","#)
        || (row.starts_with(br#"{"type":"run","agent":"Helios","title":"Harness tool step","#)
            && !row.windows(7).any(|v| v == b"\"jobId\"")))
}

fn filter(mut input: impl BufRead, mut output: impl Write) -> io::Result<()> {
    let mut line = Vec::new();
    loop {
        line.clear();
        if input.read_until(b'\n', &mut line)? == 0 {
            break;
        }
        if keep(&line) {
            output.write_all(&line)?;
        }
    }
    output.flush()
}

fn main() -> io::Result<()> {
    filter(io::stdin().lock(), io::BufWriter::new(io::stdout().lock()))
}

#[test]
fn keeps_jobs_and_unrecognized_lines_in_order() {
    let mut out = Vec::new();
    let input = br#"{"type":"notify.read","ids":[]}
{"type":"run","agent":"Helios","title":"Harness tool step","outcome":"done"}
{"type":"run","agent":"Helios","title":"Harness tool step","jobId":"abc"}
{"type":"approval"}
other"#;
    filter(&input[..], &mut out).unwrap();
    assert_eq!(
        out,
        br#"{"type":"run","agent":"Helios","title":"Harness tool step","jobId":"abc"}
{"type":"approval"}
other"#
    );
}
