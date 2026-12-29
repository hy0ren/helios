const LIMIT = 8192;
const CODE = 'I put the code in the chat.';

export class SentenceSplitter {
  private sentence = '';
  private word = '';
  private droppingWord = false;
  private mode: 'text' | 'label' | 'afterLabel' | 'destination' | 'inline' | 'code' = 'text';
  private cite: string | null = null;   // a label that may only be citation numbers, held until it's known
  private cited = false;
  private depth = 0;
  private destinationEscape = false;
  private codeLine = '';
  private codeOverflow = false;
  private ticks = 0;
  private marker = '`';
  private fence = 0;
  private prefix: string | null = '';
  private list = false;
  private output: string[] = [];

  push(text: string): string[] {
    this.output = [];
    for (const char of text) this.character(char);
    return this.output;
  }

  flush(): string[] {
    this.output = [];
    this.settle(false);
    this.finishTicks();
    this.finishWord();
    if (this.prefix) this.append(this.prefix);
    this.emit();
    this.mode = 'text';
    this.depth = this.fence = this.ticks = 0;
    this.destinationEscape = false;
    this.prefix = '';
    this.list = this.cited = false;
    return this.output;
  }

  private character(char: string) {
    if (this.mode === 'code') {
      if (char === '\n') {
        const closing = new RegExp('^ {0,3}' + this.marker + '{' + this.fence + ',}[ \t]*\r?$');
        if (!this.codeOverflow && closing.test(this.codeLine)) { this.mode = 'text'; this.prefix = ''; }
        this.codeLine = ''; this.codeOverflow = false;
      } else if (this.codeLine.length < LIMIT) this.codeLine += char;
      else this.codeOverflow = true;
      return;
    }
    if (this.cite !== null) {
      if (this.mode === 'label') {
        if (char === ']') { this.mode = 'afterLabel'; return; }
        if (/[\d,; \t–—-]/.test(char) && this.cite.length < 64) { this.cite += char; return; }
      }
      this.settle(char === '(');
    }
    if ((char === '`' || char === '~') && this.mode !== 'destination'
      && (this.mode !== 'inline' || char === this.marker)) {
      if (this.ticks && char !== this.marker) this.finishTicks();
      this.marker = char; this.ticks++; return;
    }
    if (this.finishTicks() === 'code') { if (char === '\n') this.codeLine = ''; return; }
    if (this.mode === 'inline') return;
    if (this.mode === 'destination') {
      if (this.destinationEscape) this.destinationEscape = false;
      else if (char === '\\') this.destinationEscape = true;
      else if (char === '(') this.depth++;
      else if (char === ')' && --this.depth === 0) this.mode = 'text';
      return;
    }
    if (this.mode === 'afterLabel') {
      this.mode = char === '(' ? 'destination' : 'text';
      if (char === '(') { this.depth = 1; return; }
    }
    if (this.mode === 'label' && char === ']') {
      this.finishWord(); this.mode = 'afterLabel'; return;
    }
    if (char === '[') { this.finishWord(); this.mode = 'label'; this.cite = ''; return; }
    if (this.prefix !== null) {
      if (/^[ \t\d.)*+#>-]$/.test(char) && this.prefix.length < 32) {
        this.prefix += char; return;
      }
      const prefix = this.prefix;
      this.prefix = null;
      this.list = /^\s*(?:[-+*]|\d+[.)])\s+$/.test(prefix);
      if (!this.list && !/^\s*#+\s+$/.test(prefix)) this.append(prefix.replace(/[*_~]/g, ''));
    }
    if (char === '\n') {
      this.finishWord();
      if (this.list && this.sentence.trim() && !/[.!?]$/.test(this.sentence.trim())) { this.word = '.'; this.finishWord(); }
      this.append(' ');
      this.prefix = ''; this.list = false;
    } else if (/\s/.test(char)) {
      this.finishWord(); this.append(' ');
    } else if (char !== '*' && char !== '_' && char !== '~') {
      if (this.word.length < LIMIT) this.word += char;
      else this.droppingWord = true;
    }
  }

  // Citation numbers like [1, 3] are dropped; anything else, or a link's text, is spoken after all.
  private settle(link: boolean) {
    const held = this.cite;
    if (held === null) return;
    this.cite = null;
    if (this.mode === 'afterLabel' && !link && /\d/.test(held)) { this.cited = true; return; }
    const mode = this.mode;
    this.mode = 'label';
    for (const char of held) this.character(char);
    if (mode === 'afterLabel') this.finishWord();
    this.mode = mode;
  }

  private finishTicks() {
    if (!this.ticks) return this.mode;
    const ticks = this.ticks; this.ticks = 0;
    this.finishWord();
    if (this.mode === 'code') {
      if (ticks >= this.fence) { this.mode = 'text'; this.prefix = ''; }
    } else if (this.mode === 'inline') {
      if (ticks === this.fence) this.mode = 'text';
    } else {
      if (this.marker === '~' && ticks < 3) return this.mode;
      this.fence = ticks;
      if (ticks >= 3) {
        this.emit(); this.output.push(CODE); this.mode = 'code'; this.codeLine = 'opening'; this.codeOverflow = false;
      } else this.mode = 'inline';
    }
    return this.mode;
  }

  private finishWord() {
    const word = this.word;
    this.word = '';
    if (this.cited && word) {
      if (/^[.,;:!?)…。、](?!\d)/.test(word)) this.sentence = this.sentence.trimEnd();
      this.cited = false;
    }
    if (!this.droppingWord && !/^[<(]*(?:https?:\/\/|www\.)/i.test(word)) this.append(word);
    this.droppingWord = false;
  }

  private append(text: string) {
    for (const char of text) {
      if (/\s/.test(char)) {
        const trimmed = this.sentence.trim();
        if (/[.!?]["'”’)]*$/.test(trimmed) && !this.abbreviation(trimmed)) this.emit();
        else if (this.sentence && !this.sentence.endsWith(' ')) {
          if (this.sentence.length === LIMIT) this.emitFragment();
          if (this.sentence) this.sentence += ' ';
        }
      } else {
        if (this.sentence.length + char.length > LIMIT) this.emitFragment();
        this.sentence += char;
      }
    }
  }

  private emitFragment() {
    let boundary = this.sentence.lastIndexOf(' ');
    while (boundary > 0) {
      const before = this.sentence.slice(Math.max(0, boundary - 12), boundary);
      if (!this.abbreviation(before) && !/\b\d{1,2}:\d{2}$/.test(before)) break;
      boundary = this.sentence.lastIndexOf(' ', boundary - 1);
    }
    if (boundary <= 0) { this.emit(); return; }
    this.output.push(this.sentence.slice(0, boundary));
    this.sentence = this.sentence.slice(boundary + 1);
  }

  private abbreviation(text: string) {
    return /(?:\b(?:Dr|Mr|Mrs|Ms|Prof|Sr|Jr|St|vs|etc)\.|\b[ap]\.m\.|\be\.g\.|\bi\.e\.|\b[A-Z]\.)$/i.test(text);
  }

  private emit() {
    const text = this.sentence.trim();
    if (text) this.output.push(text);
    this.sentence = '';
  }
}
