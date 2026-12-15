/* Canonical prototype fixtures. Replace through H.data.replace/load; pages own presentation only. */
(function () {
  const H = window.Helios;
  H.fixtures = {};
  H.fixtures.agents = {
    scout: { n: 'Scout', b: 'b-clothing', role: 'Market research', s: 'run', tool: 'Claude Code', pct: 64, read: '64%', since: 485,
      task: 'Comparing price ladders across 14 streetwear brands', meta: '9 of 14 brands priced',
      cadence: 'Every Monday at 4:00 PM, and when you ask', grp: 'sched', next: 'Mon 4:00 PM',
      last: ['Mon 4:40 PM', 'Weekly market scan, 3 new brands to watch'], uses: 'obsidian-notes, web search' },
    ledger: { n: 'Ledger', b: 'b-clothing', role: 'Supplier quotes', s: 'run', tool: 'OpenCode', pct: 60, steps: 5, read: '3 of 5', since: 450,
      task: 'Collecting quotes for 150 heavyweight tees', meta: '3 of 5 quotes back, 2 due Oct 31',
      cadence: 'Every hour, 8:00 AM to 10:00 PM', grp: 'sched', next: '10:00 AM',
      last: ['8:12 AM', 'Atlas Knit quoted $14.20 a tee'], uses: 'Gmail, obsidian-notes' },
    sketch: { n: 'Sketch', b: 'b-clothing', role: 'Mockup designs', s: 'sched', tool: 'Claude Code', read: 'Thu 9:00 PM',
      task: 'Draws the last 3 of 9 VYCE / Solace mockups', cadence: 'Every Thursday at 9:00 PM', grp: 'sched', next: 'Thu 9:00 PM',
      last: ['Fri 12:40 AM', 'Drew the crew tee mockup v3'], uses: 'frontend-design, Mac Studio files' },
    builder: { n: 'Builder', b: 'b-print', role: 'Portfolio site', s: 'run', tool: 'Claude Code', pct: 58, steps: 7, read: '58%', since: 554,
      task: 'Building the photography portfolio and booking page', meta: 'Step 4 of 7, the portfolio grid',
      cadence: 'When you approve a job', grp: 'ask', next: 'Your review at step 5',
      last: ['Thu 3:10 PM', 'Fixed the booking form on mobile'], uses: 'frontend-design, GitHub' },
    lister: { n: 'Lister', b: 'b-print', role: 'Gallery SEO', s: 'sched', tool: 'OpenCode', read: 'Fri 7:00 AM', warn: true,
      task: 'Refreshes titles and alt text on 12 galleries, then retries Saturday’s photo export', cadence: 'Every Friday at 7:00 AM', grp: 'sched', next: 'Fri 7:00 AM',
      last: ['Sat 7:20 PM', 'Photo export stopped at 9 of 23'], uses: 'gallery-seo' },
    recruiter: { n: 'Recruiter', b: 'b-career', role: 'Internship search', s: 'run', tool: 'Codex', read: '30%', since: 570,
      task: 'Scanning 40 job boards for summer 2027 roles', cadence: 'Every night at 1:00 AM, and when you ask', grp: 'sched', next: '1:00 AM',
      last: ['1:00 AM', 'Found 4 new internship postings'], uses: 'Gmail, Obsidian vault' },
    tailor: { n: 'Tailor', b: 'b-career', role: 'Resume tailoring', s: 'sched', tool: 'Codex', read: '11:00 AM',
      task: 'Fits your resume to each posting you approve', cadence: 'After you approve a posting', grp: 'ask', next: '11:00 AM, after your review',
      last: ['9:40 AM', 'Matched your resume to 3 drafts'], uses: 'resume-tailor, docx, pdf' },
    reader: { n: 'Reader', b: 'b-research', role: 'Paper digests', s: 'sched', tool: 'Helios General (Flash Next)', read: '2:00 AM',
      task: 'Builds the daily arXiv and PubMed digest for the lactate threshold paper', cadence: 'Every night at 2:00 AM, digest at 6:00 AM', grp: 'sched', next: '2:00 AM',
      last: ['6:00 AM', 'Picked 3 papers from 186 abstracts'], uses: 'Offline library, obsidian-notes' },
    scribe: { n: 'Scribe', b: 'b-research', role: 'Paper drafting', s: 'sched', tool: 'Claude Code', read: '9:00 PM',
      task: 'Drafts the Results section, 1,980 of 3,000 words', cadence: 'Weeknights at 9:00 PM until Nov 15', grp: 'sched', next: '9:00 PM',
      last: ['Mon 9:48 PM', 'Added 640 words to Results'], uses: 'docx, Obsidian vault' },
    herald: { n: 'Herald', b: 'b-hq', role: 'Briefing', s: 'sched', tool: 'Helios General (Flash Next)', read: '5:30 AM',
      task: 'Writes the morning briefing', cadence: 'Every day at 5:30 AM, weekly review on Sundays', grp: 'sched', next: '5:30 AM',
      last: ['5:33 AM', 'Wrote today’s briefing in 3 minutes'], uses: 'Google Calendar, Gmail, Obsidian vault' },
    librarian: { n: 'Librarian', b: 'b-hq', role: 'Vault', s: 'run', tool: 'Helios General (Flash Next)', read: '214 filed', always: true,
      task: 'Filing and linking notes in the Obsidian vault', cadence: 'Always on', grp: 'always', next: 'Always on',
      last: ['9:36 AM', 'Filed Ledger’s quote sheet'], uses: 'obsidian-notes, Obsidian vault' },
    sync: { n: 'Sync', b: 'b-hq', role: 'Configs', s: 'need', tool: 'Helios General (Flash Next)', read: 'Needs you', since: 562,
      task: 'Wants to install the Google Calendar MCP in Cursor', cadence: 'Every day at 8:00 AM', grp: 'sched', next: 'Wed 8:00 AM',
      last: ['8:00 AM', 'Found 3 differences across 5 coding tools'], uses: 'Tool hub, 5 coding tools' },
    triage: { n: 'Triage', b: 'b-hq', role: 'Inbox', s: 'sched', tool: 'Helios General (Flash Next)', read: '10:00 AM',
      task: 'Sorts new mail and flags what needs a reply', cadence: 'Every 15 minutes', grp: 'sched', next: '10:00 AM',
      last: ['9:45 AM', 'Sorted 12 emails, 2 need replies'], uses: 'Gmail' }
  };
  H.fixtures.people = [
    { id: 'marcus', name: 'Marcus Lee', ini: 'ML', circle: 'Friendship', groups: ['College', 'Gym crew'], verb: 'saw',
      line: 'New fintech job in Austin. Training for his first half marathon.',
      last: '2026-09-15', lastWhat: 'Coffee at Blue Bottle', cadence: 21, bday: '2026-10-23', turns: 24,
      bring: [['Birthday Friday: dinner with the Gym crew, or just the two of you?', false], ['How the half training is going; offer your 10-week plan', false], ['Austin move in January. Does he want help packing?', false]],
      updates: [['2026-10-12', 'Signed up for his first half marathon, Austin, Feb 21'], ['2026-09-30', 'Accepted a fintech job in Austin. Starts remote Nov 2, moves in January'], ['2026-08-21', 'Finished his summer internship']],
      log: [['2026-09-15', 'Coffee at Blue Bottle', 'Downtown'], ['2026-08-29', 'Long run, 14 mi', 'River loop'], ['2026-08-08', 'Gym crew barbecue', 'Sam’s place'], ['2026-07-11', 'Climbing day', 'The Spot']] },
    { id: 'priya', name: 'Priya Shah', ini: 'PS', circle: 'Friendship', groups: ['College'], verb: 'saw',
      line: 'Applying to PhD programs. Pottery class on Thursdays.',
      last: '2026-10-09', lastWhat: 'Study session and tacos', cadence: 21, bday: '2027-03-14', turns: 23,
      bring: [['Which programs she’s most excited about', false], ['Offer to read her statement of purpose', true], ['Ask to see the mugs from pottery', false]],
      updates: [['2026-10-15', 'Submitted the first of six PhD applications'], ['2026-09-10', 'Started a wheel-throwing class on Thursdays']],
      log: [['2026-10-09', 'Study session and tacos', 'Library, then Taqueria Sol'], ['2026-09-19', 'Farmers market', 'Old town'], ['2026-08-30', 'Board game night', 'Her apartment']] },
    { id: 'jordan', name: 'Jordan Ellis', ini: 'JE', circle: 'Friendship', groups: ['Hometown'], verb: 'saw',
      line: 'Got engaged to Casey in August. You’ve only texted since.',
      last: '2026-07-18', lastWhat: 'Lake day back home', cadence: 60, bday: '2027-05-02', turns: 24,
      bring: [['Congratulate properly on the engagement; ask how Casey asked', false], ['Wedding date and where', false], ['Thanksgiving: you’re both home that week', false]],
      updates: [['2026-08-22', 'Got engaged to Casey'], ['2026-06-01', 'Started as a physical therapist at the clinic back home']],
      log: [['2026-07-18', 'Lake day', 'Hometown'], ['2025-12-26', 'Holiday bar night', 'Hometown']] },
    { id: 'sam', name: 'Sam Ortiz', ini: 'SO', circle: 'Friendship', groups: ['Gym crew'], verb: 'saw',
      line: 'Cutting for a powerlifting meet on Dec 12.',
      last: '2026-10-15', lastWhat: 'Thursday lift', cadence: 7, bday: '2027-07-09', turns: 25,
      bring: [['Weigh-in progress, and skip food-centric plans until the meet', false], ['Whether you can make the meet on Dec 12', false]],
      updates: [['2026-10-01', 'Registered for the Dec 12 meet, 83 kg class']],
      log: [['2026-10-15', 'Thursday lift', 'Iron Works gym'], ['2026-10-13', 'Tuesday lift', 'Iron Works gym'], ['2026-10-08', 'Thursday lift', 'Iron Works gym']] },
    { id: 'taylor', name: 'Taylor Kim', ini: 'TK', circle: 'Friendship', groups: ['Research lab'], verb: 'saw',
      line: 'Co-author on your poster. Bouldering most weekends.',
      last: '2026-10-17', lastWhat: 'Bouldering', cadence: 7, bday: '2027-04-27', turns: 24,
      bring: [['Figure 3 revisions before the Dec 4 symposium', false], ['Bouldering Saturday?', false]],
      updates: [['2026-10-09', 'Shared the news: your joint poster is in the Dec 4 symposium']],
      log: [['2026-10-17', 'Bouldering', 'Granite gym'], ['2026-10-02', 'Poster session dry run', 'Lab 214']] },
    { id: 'mom', name: 'Mom', ini: 'M', circle: 'Family', groups: ['Family'], verb: 'talked',
      line: 'Running the kitchen remodel. Planning Thanksgiving around it.',
      last: '2026-10-11', lastWhat: 'Sunday call', cadence: 7, bday: '2027-02-08',
      bring: [['Confirm Alex is coming for Thanksgiving', false], ['Ask whether the cabinets arrived', false], ['Your flight or drive home, Nov 25', false]],
      updates: [['2026-10-06', 'Ordered the cabinets; the kitchen should be done mid-November'], ['2026-09-20', 'Decided on Thanksgiving at home if the kitchen is done, Aunt Carol’s if not']],
      log: [['2026-10-11', 'Sunday call', 'Phone, 40 min'], ['2026-10-04', 'Sunday call', 'Phone, 25 min'], ['2026-08-15', 'Weekend visit', 'Home']] },
    { id: 'dad', name: 'Dad', ini: 'D', circle: 'Family', groups: ['Family'], verb: 'talked',
      line: 'Tiling the new kitchen himself. Wants to see your marathon.',
      last: '2026-10-11', lastWhat: 'Sunday call', cadence: 7, bday: '2027-06-19',
      bring: [['How the tiling is going', false], ['Dec 6 marathon: where to stand, mile 20', false]],
      updates: [['2026-10-11', 'Booked a hotel for your Dec 6 marathon']],
      log: [['2026-10-11', 'Sunday call', 'Phone, 40 min'], ['2026-08-15', 'Weekend visit', 'Home']] },
    { id: 'reyes', name: 'Dr. Ana Reyes', ini: 'AR', circle: 'Mentorship', groups: ['Mentorship', 'Research lab'], verb: 'met',
      line: 'Your research mentor. Paper draft due Nov 15; she’s writing your recommendation letter.',
      last: '2026-10-13', lastWhat: 'Weekly research sync', cadence: 7, bday: null,
      next: ['Today, 10:00', 'Research sync, Lab 214', 'in 8 min'],
      fact: ['Nov 15', 'Paper draft due', 'Methods still open'],
      bring: [['Methods section status for the Nov 15 draft', false], ['Recommendation letter: send her your resume and the Nov 1 deadline', false], ['Poster with Taylor for Dec 4', false]],
      updates: [['2026-10-13', 'Agreed to write your recommendation letter'], ['2026-09-29', 'Set the paper draft deadline for Nov 15']],
      log: [['2026-10-13', 'Weekly research sync', 'Lab 214'], ['2026-10-06', 'Weekly research sync', 'Lab 214'], ['2026-09-29', 'Weekly research sync', 'Lab 214']] },
    { id: 'chris', name: 'Chris Novak', ini: 'CN', circle: 'Professional network', groups: ['Professional network'], verb: 'met',
      line: 'Recruiter at Kestrel Partners, a quant firm. Asked for times to chat next week.',
      last: '2026-09-24', lastWhat: 'Career fair', cadence: 30, bday: null,
      next: ['Next week', 'Intro call, not scheduled', 'reply needed'],
      fact: ['Summer 2027', 'Quant research internship', 'Ask on the call'],
      bring: [['Send times: Tuesday or Thursday after 2', false], ['Ask about the summer 2027 quant research internship', false]],
      updates: [['2026-10-19', 'Asked for times to chat next week'], ['2026-09-24', 'Met you at the fall career fair']],
      log: [['2026-09-24', 'Career fair', 'Student center']] },
    { id: 'elena', name: 'Elena Park', ini: 'EP', circle: 'Professional network', groups: ['Professional network'], verb: 'talked',
      line: 'Your manager from the summer internship.',
      last: '2026-08-14', lastWhat: 'Farewell coffee', cadence: 60, bday: null,
      fact: ['Sep 1', 'Promoted to engineering lead', 'Congratulate her'],
      bring: [['Ask her to be a reference before recruiting season', false], ['Share the poster acceptance', false]],
      updates: [['2026-09-01', 'Got promoted to engineering lead']],
      log: [['2026-08-14', 'Farewell coffee', 'Office café']] }
  ];
  H.fixtures.jobs = [
    { id: 'landing', t: 'Photography portfolio build', agent: 'Builder', proj: 'Photography Business', tool: 'Claude Code', cat: 'cc', st: 'run', pct: 58, steps: 7, step: 4,
      prog: 'Step 4 of 7', appr: 'Approved', when: 'Started 9:14 AM', ctx: 'Builder is laying out the portfolio grid in Claude Code. Preview link after step 5, the client booking form.' },
    { id: 'intern', t: 'Internship search', agent: 'Recruiter', proj: 'Career', tool: 'Codex', cat: 'codex', st: 'run', pct: 30, boards: 12,
      prog: '12 of 40 boards', appr: 'Not needed', when: 'Started 9:30 AM', ctx: 'Recruiter is scanning 40 job boards for summer 2027 quant and fintech internships in Austin, NYC or remote.' },
    { id: 'apps', t: 'Review 3 internship applications', agent: 'Recruiter', proj: 'Career', tool: 'Codex', cat: 'codex', st: 'need',
      prog: '3 of 3 drafted', appr: 'review', when: 'Ready 9:40 AM', acts: 'Review applications|Open source app to send|Edit cover letters', ctx: 'Fathom Systems, Brightline Energy and Northbeam Analytics. Tailor matched your resume to each posting. Recruiter drafts only. Send reviewed applications yourself in the source app.' },
    { id: 'mcp', t: 'Install Google Calendar MCP in Cursor', agent: 'Sync', proj: 'Project HELIOS', tool: 'Helios General (Flash Next)', cat: 'local', st: 'need',
      prog: 'Ready to install', appr: 'approve', when: 'Asked 9:22 AM', acts: 'Approve install|See what it can access', ctx: 'Sync wants to add the Google Calendar MCP server to Cursor so it matches Claude Code and Codex. It can read and create events.' },
    { id: 'tailor', t: 'Tailor resume for 3 postings', agent: 'Tailor', proj: 'Career', tool: 'Codex', cat: 'codex', st: 'sched',
      prog: 'After your review', appr: 'Not needed', when: 'Today 11:00 AM', ctx: 'Runs after you review the applications.' },
    { id: 'seo', t: 'Photography gallery SEO refresh', agent: 'Lister', proj: 'Photography Business', tool: 'OpenCode', cat: 'opencode', st: 'sched',
      prog: '12 galleries', appr: 'Not needed', when: 'Fri 7:00 AM', ctx: 'Rewrites titles and alt text on 12 portfolio galleries, then retries Saturday’s photo export.' },
    { id: 'mockups', t: 'VYCE / Solace mockups, last 3 of 9', agent: 'Sketch', proj: 'VYCE / Solace', tool: 'Claude Code', cat: 'cc', st: 'sched',
      prog: '3 designs', appr: 'Not needed', when: 'Thu 9:00 PM', ctx: 'The last 3 of 9 mockups for the VYCE / Solace line-up.' },
    { id: 'digest', t: 'arXiv and PubMed digest', agent: 'Reader', proj: 'Research', tool: 'Helios General (Flash Next)', cat: 'local', st: 'sched',
      prog: 'Daily', appr: 'Not needed', when: 'Tomorrow 6:00 AM', ctx: 'Daily digest for the paper with Dr. Reyes.' },
    { id: 'methods', t: 'Draft the Results section', agent: 'Scribe', proj: 'Research', tool: 'Claude Code', cat: 'cc', st: 'sched',
      prog: '1,980 of 3,000 words', appr: 'Not needed', when: 'Today 9:00 PM', ctx: 'The paper draft for Dr. Reyes is due Nov 15. The methods section is with her now.' },
    { id: 'brief-next', t: 'Morning briefing', agent: 'Herald', proj: 'Project HELIOS', tool: 'Helios General (Flash Next)', cat: 'local', st: 'sched',
      prog: 'Daily', appr: 'Not needed', when: 'Tomorrow 5:30 AM', ctx: 'Herald writes the briefing every day at 5:30 AM.' },
    { id: 'triage-next', t: 'Inbox triage', agent: 'Triage', proj: 'Project HELIOS', tool: 'Helios General (Flash Next)', cat: 'local', st: 'sched',
      prog: 'Every 15 min', appr: 'Not needed', when: 'Next 10:00 AM', ctx: 'Sorts new mail every 15 minutes.' },
    { id: 'triage', t: 'Inbox triage', agent: 'Triage', proj: 'Project HELIOS', tool: 'Helios General (Flash Next)', cat: 'local', st: 'done',
      prog: 'Sorted 12 emails', appr: 'Not needed', when: '9:45 AM', ctx: 'Sorted 12 emails; 2 need replies.' },
    { id: 'skillsync', t: 'Skill and MCP sync check', agent: 'Sync', proj: 'Project HELIOS', tool: 'Helios General (Flash Next)', cat: 'local', st: 'done',
      prog: 'Found 3 differences', appr: 'Not needed', when: '8:00 AM', ctx: 'Compared the hub with 5 coding tools.' },
    { id: 'brief', t: 'Morning briefing', agent: 'Herald', proj: 'Project HELIOS', tool: 'Helios General (Flash Next)', cat: 'local', st: 'done',
      prog: 'Done in 3 min', appr: 'Not needed', when: '5:33 AM', ctx: '2 emails need replies, 3 events, 1 birthday this week.' },
    { id: 'vault', t: 'Link new vault notes', agent: 'Librarian', proj: 'Project HELIOS', tool: 'Helios General (Flash Next)', cat: 'local', st: 'done',
      prog: '214 notes linked', appr: 'Not needed', when: '3:10 AM', ctx: 'Linked 214 notes in the Obsidian vault overnight.' },
    { id: 'competitors', t: 'Streetwear competitor scan', agent: 'Scout', proj: 'VYCE / Solace', tool: 'Claude Code', cat: 'cc', st: 'done',
      prog: '18 brands', appr: 'Not needed', when: 'Mon 4:12 PM', ctx: 'Compared 18 streetwear brands on price, fabric and drop cadence.' },
    { id: 'quotes', t: 'Heavyweight tee quotes, first 2 of 5', agent: 'Ledger', proj: 'VYCE / Solace', tool: 'OpenCode', cat: 'opencode', st: 'done',
      prog: '$15.90 and $21.80 a unit', appr: 'Not needed', when: 'Mon 2:05 PM', ctx: 'Northbound Apparel and Fernway Mills quoted the heavyweight tee at 150 pieces. Atlas Knit came in at $14.20 this morning.' },
    { id: 'photos', t: 'Export photography portfolio selects', agent: 'Lister', proj: 'Photography Business', tool: 'OpenCode', cat: 'opencode', st: 'fail',
      prog: 'Stopped at 9 of 23', appr: 'retry', why: 'Source files unavailable at photo 9', acts: 'Retry|Show the log', when: 'Sat 7:20 PM', ctx: 'The source files became unavailable during export. Lister retries it Friday at 7:00 AM.' }
  ];
  H.fixtures.knowledge = [
    { lib: 'wikipedia', t: 'Tapering (sport)', s: 'Cutting training volume in the one to three weeks before a race so the body can recover while keeping its fitness.', m: 'Article, 2,140 words' },
    { lib: 'papers', t: 'Effects of tapering on performance: a meta-analysis', s: 'A two-week taper that cuts volume by 41 to 60% while keeping intensity gave the largest gains in endurance performance.', m: 'PubMed abstract, 2007' },
    { lib: 'wikipedia', t: 'Marathon', s: 'Most training plans peak with a long run of 18 to 22 miles, followed by a taper of two to three weeks.', m: 'Article, 9,800 words' },
    { lib: 'wikimed', t: 'Carbohydrate loading', s: 'Raising carbohydrate intake during the taper week fills muscle glycogen stores before an endurance race.', m: 'Medical article' },
    { lib: 'papers', t: 'Creatine supplementation and endurance performance', s: 'At 3 to 5 g a day, creatine had no effect on running economy and a small benefit for repeated sprints.', m: 'PubMed abstract, 2021' },
    { lib: 'wikimed', t: 'Iliotibial band syndrome', s: 'A common cause of outer knee pain in runners. It usually eases with lower mileage and hip strengthening.', m: 'Medical article' },
    { lib: 'wikimed', t: 'Vitamin D', s: 'Adults commonly take 1,000 to 2,000 IU a day; levels drop in autumn and winter at northern latitudes.', m: 'Medical article' },
    { lib: 'stackoverflow', t: 'How do I debounce a function in TypeScript?', s: 'Wrap the call in a closure that clears and resets a timer, and type the returned function with Parameters<T>.', m: '412 votes, accepted answer' },
    { lib: 'devdocs', t: 'CSS grid-template-columns', s: 'repeat(auto-fill, minmax(240px, 1fr)) lays out as many columns as fit.', m: 'MDN, CSS' },
    { lib: 'devdocs', t: 'Array.prototype.flatMap()', s: 'Maps each element, then flattens the result one level deep.', m: 'MDN, JavaScript' },
    { lib: 'osm', t: 'River loop trail', s: 'A 6.1 mile paved loop along the river with mile markers and two water fountains.', m: 'Trail, 6.1 mi' },
    { lib: 'gutenberg', t: 'Meditations by Marcus Aurelius', s: 'Personal notes on discipline and calm, written by a Roman emperor while on campaign.', m: 'Book, 1634 translation' },
    { lib: 'papers', t: 'Sleep extension and athletic performance', s: 'Adding about two hours of sleep a night for several weeks improved sprint times and reaction time in college athletes.', m: 'PubMed abstract, 2011' }
  ];
  H.fixtures.notifications = [
    { time: '9:45 AM', tone: 'done', source: 'job', by: 'Triage', title: 'Inbox triage sorted 12 emails', detail: 'Chris Novak and Dr. Reyes need replies.', link: ['briefing', 'today'] },
    { time: '9:40 AM', tone: 'need', source: 'job', by: 'Recruiter', title: 'Review 3 internship applications', detail: 'Fathom Systems, Brightline Energy and Northbeam Analytics. Recruiter drafts only. Send reviewed applications yourself in the source app.', link: ['briefing', 'jobs'], approve: 'apps' },
    { time: '9:22 AM', tone: 'need', source: 'job', by: 'Sync', title: 'Approve the Google Calendar MCP install in Cursor', detail: 'It can read and create events, so Cursor matches Claude Code and Codex.', link: ['briefing', 'jobs'], approve: 'mcp' },
    { time: '8:12 AM', tone: 'done', source: 'agent', by: 'Ledger', title: 'Atlas Knit quoted $14.20 a tee', detail: 'Quote 3 of 5 for the heavyweight tee at 150 pieces.', link: ['agents', 'b-clothing'] },
    { time: '8:00 AM', tone: 'done', source: 'job', by: 'Sync', title: 'Found 3 differences across the 5 coding tools', detail: 'The daily skill and MCP check.', link: ['plugins', 'overview'] },
    { time: '7:00 AM', tone: 'need', source: 'connector', by: 'Garmin Connect', title: 'Garmin Connect needs you to sign in again', detail: 'The token expired, so runs and sleep have not synced for 2 days.', link: ['connectors', 'health'] },
    { time: '6:00 AM', tone: 'done', source: 'agent', by: 'Reader', title: 'Sent the daily digest', detail: '3 papers from 186 new abstracts.', link: ['agents', 'b-research'], read: true },
    { time: '5:33 AM', tone: 'done', source: 'agent', by: 'Herald', title: 'This morning’s briefing is ready', detail: '2 emails need replies, 3 events and 1 birthday this week.', link: ['briefing', 'today'], read: true },
    { time: '3:10 AM', tone: 'done', source: 'agent', by: 'Librarian', title: 'Linked 214 new notes in the vault', detail: 'Overnight, across the Research folder.', link: ['agents', 'b-hq'], read: true },
    { time: '1:00 AM', tone: 'done', source: 'agent', by: 'Recruiter', title: 'Found 4 new internship postings', detail: 'From the nightly board scan.', link: ['agents', 'b-career'], read: true },
    { day: 'Mon', time: '9:48 PM', tone: 'done', source: 'agent', by: 'Scribe', title: 'Added 640 words to the Results section', detail: '1,980 of 3,000 words for the paper with Dr. Reyes.', link: ['agents', 'b-research'], read: true },
    { day: 'Sun', time: '6:10 PM', tone: 'done', source: 'agent', by: 'Herald', title: 'Wrote the weekly review', link: ['briefing', 'week'], read: true },
    { day: 'Sat', time: '7:20 PM', tone: 'warn', source: 'job', by: 'Lister', title: 'Photography export stopped at 9 of 23', detail: 'The source files were unavailable. Friday’s 7:00 AM run retries it.', link: ['briefing', 'jobs'], read: true }
  ].map((n, i) => Object.assign({id: 'n' + (i + 1), day: 'Today', tone: 'info', source: 'system', by: 'Helios', read: false}, n));
  H.fixtures.transactions = [
    ['Oct 19', 'Etsy payout', 'Print shop', 212.40],
    ['Oct 18', 'Trader Joe’s', 'Groceries', -64.18],
    ['Oct 17', 'Trailhead Running Co.', 'Running gear', -142.00, 'dup'],
    ['Oct 17', 'Trailhead Running Co.', 'Running gear', -142.00, 'dup'],
    ['Oct 16', 'Transfer to Ally HYSA', 'Savings', -400.00],
    ['Oct 15', 'University TA stipend', 'Income', 1450.00],
    ['Oct 14', 'Venmo to Alex, dinner', 'Dining', -38.50],
    ['Oct 13', 'Strava', 'Subscriptions', -14.99, 'up'],
    ['Oct 12', 'Shell', 'Gas', -41.20],
    ['Oct 10', 'Rent share, Zelle', 'Housing', -725.00],
    ['Oct 9', 'Spotify Student', 'Subscriptions', -5.99],
    ['Oct 8', 'Chipotle', 'Dining', -13.85]
  ].map(([date, merchant, category, amount, flag], i) => ({id: 'tx-' + (i + 1), date: '2026-10-' + date.split(' ')[1].padStart(2, '0'), displayDate: date, merchant, category, amount, currency: 'USD', flag}));
  H.fixtures.cards = [
    { id: 'chase', name: 'Chase Sapphire Preferred', bank: 'Chase', mask: '••4412', bal: 1284.17, closed: 'Oct 9', due: 'Tue, Nov 3', dueS: 'Nov 3', days: 14, min: 35.00, last: [942.60, 'Oct 2'], apr: '21.49%', aprNote: 'No interest charged, paid in full', auto: true, limit: 12000, remind: 'Nov 1',
      fee: '$95', feeNext: 'Feb 2027', pts: '48,210', ptsName: 'Ultimate Rewards', ptsVal: 603 },
    { id: 'amex', name: 'Amex Gold', bank: 'Amex', mask: '••1007', bal: 678.40, closed: 'Oct 12', due: 'Mon, Nov 9', dueS: 'Nov 9', days: 20, min: 40.00, last: [512.33, 'Oct 8'], apr: '23.99%', aprNote: 'Pay Over Time, no balance carried', auto: false, limit: null, remind: 'Nov 6', newCh: 214.00,
      fee: '$325', feeNext: 'Jul 2027', pts: '31,560', ptsName: 'Membership Rewards', ptsVal: 315 }
  ];
  H.fixtures.holdings = [
    { t: 'VTI', n: 'Total stock market ETF', sh: 24, px: 338.40, d: 0.45, plaid: [{ sh: 16, px: 268.10, date: '2024-06-03' }, { sh: 8, px: 302.30, date: '2025-04-10' }] },
    { t: 'QQQM', n: 'Nasdaq-100 ETF', sh: 12, px: 256.30, d: 0.74, plaid: [{ sh: 12, px: 214.10, date: '2025-01-15' }] },
    { t: 'NVDA', n: 'NVIDIA', sh: 14, px: 211.85, d: 4.70, plaid: null, why: 'Transferred in from Robinhood in 2025, so Fidelity has no cost basis' },
    { t: 'VXUS', n: 'Total international ETF', sh: 40, px: 72.15, d: 0.30, plaid: [{ sh: 40, px: 63.20, date: '2024-09-20' }] }
  ];
  H.fixtures.runs = [
    [0, '9:47 AM', 'scout', 'cc', 'done', 'Added District Supply to the price ladder, 9 of 14 brands',
      [['Searched', 'District Supply fall collection, 6 product pages'], ['Wrote', 'Comparing tee $44, hoodie $88, shorts $52']], ['VYCE-Solace/price-ladder.md'], ['Open VYCE / Solace building', '#/agents/b-clothing']],
    [0, '9:45 AM', 'triage', 'mcp', 'done', 'Sorted 12 emails. Chris Novak and Dr. Reyes need replies',
      [['Called', 'gmail.search, new mail since 9:30 AM'], ['Labelled', '10 as read later, 2 as needs reply'], ['Model', 'Helios General (Flash Next) ranked them']], ['Gmail, 12 threads'], ['Open notifications', '#/command/inbox'], 'Gmail MCP'],
    [0, '9:40 AM', 'recruiter', 'codex', 'need', 'Drafted 3 applications for your review: Fathom, Brightline and Northbeam',
      [['Ran', 'codex exec "draft applications" in ~/vault/Career'], ['Handed', 'the 3 postings to Tailor, who matched your resume'], ['Held', 'nothing is sent until you approve']],
      ['Career/Applications/fathom-systems.md', 'Career/Applications/brightline-energy.md', 'Career/Applications/northbeam-analytics.md'], ['Open job', '#/briefing/jobs']],
    [0, '9:30 AM', 'recruiter', 'codex', 'run', 'Started scanning 40 job boards for summer 2027 internships',
      [['Ran', 'codex exec "internship search" with the career-boards list'], ['Reading', 'board 12 of 40 when this page opened']], ['Career/Internships/boards.md'], ['Open chat', '#/chats/chat-intern']],
    [0, '9:22 AM', 'sync', 'gen', 'need', 'Asked to install the Google Calendar MCP in Cursor',
      [['Compared', 'MCP servers in Claude Code, Codex, Cursor, Antigravity and OpenCode'], ['Found', 'Cursor is the only tool without Google Calendar'], ['Held', 'installs wait for your approval']],
      ['~/.cursor/mcp.json (not changed yet)'], ['Open MCP servers', '#/plugins/mcp']],
    [0, '9:14 AM', 'builder', 'cc', 'run', 'Building the photography portfolio, step 4 of 7. You approved it at 9:13 AM',
      [['Approved', 'by you from your phone at 9:13 AM'], ['Ran', 'claude -p "build the portfolio" in ~/code/photo-site'], ['Ran', 'npm run build, passed'], ['Now', 'laying out the portfolio grid']],
      ['src/pages/index.astro', 'src/components/Gallery.astro', 'GitHub, photo-site repo'], ['Open chat', '#/chats/chat-print']],
    [0, '8:12 AM', 'ledger', 'mcp', 'done', 'Atlas Knit quoted $14.20 a tee at 150 pieces, quote 3 of 5',
      [['Called', 'gmail.get_thread, Atlas Knit reply'], ['Wrote', 'the quote into unit-costs.xlsx'], ['Handed', 'the sheet to Librarian at 9:36 AM']], ['Gmail, 1 thread', 'VYCE-Solace/unit-costs.xlsx'], ['Open VYCE / Solace', '#/projects/p-clothing'], 'Gmail MCP'],
    [0, '8:00 AM', 'sync', 'gen', 'done', 'Daily check found 3 differences across the 5 coding tools',
      [['Read', 'instructions, skills and MCP configs in 5 tools'], ['Found', 'Codex instructions from Oct 2, OpenCode pdf skill v1.2, Antigravity vault path']], ['~/.codex/AGENTS.md', '~/.config/opencode/skills/pdf/', '~/.gemini/settings.json'], ['Open Plugins', '#/plugins/overview']],
    [0, '6:00 AM', 'reader', 'gen', 'done', 'Sent the daily digest: 3 papers from 186 new abstracts',
      [['Read', '186 abstracts from the 2:00 AM index'], ['Picked', '3 on lactate threshold testing'], ['Wrote', 'the digest into the Research folder']], ['Research/Digests/2026-10-20.md'], ['Open Research', '#/pillars/professional%3AResearch']],
    [0, '5:33 AM', 'herald', 'gen', 'done', 'Wrote this morning’s briefing in 3 minutes',
      [['Called', 'calendar.list_events for today and this week'], ['Called', 'gmail.search, unread since Monday 6:00 PM'], ['Wrote', '2 replies needed, 3 events, 1 birthday']], ['Google Calendar', 'Gmail', 'Briefings/2026-10-20.md'], ['Open briefing', '#/briefing/today']],
    [0, '4:00 AM', 'helios', 'gen', 'done', 'Restarted the model server for the nightly update and reloaded Helios General (Flash Next)',
      [['Stopped', 'llama.cpp server, no jobs running'], ['Updated', 'llama.cpp to the Oct 19 build'], ['Loaded', 'Helios General (Flash Next) in 2 min 40 s']], ['Mac Studio, 116 GB memory in use'], ['Open local models', '#/command/models']],
    [0, '3:10 AM', 'librarian', 'gen', 'done', 'Rebuilt the links across the Research folder',
      [['Scanned', '412 notes in Research'], ['Linked', '61 notes to the threshold paper outline']], ['Obsidian vault, Research/'], ['Open Helios HQ', '#/agents/b-hq']],
    [0, '2:00 AM', 'reader', 'gen', 'done', 'Rebuilt the arXiv and PubMed index',
      [['Fetched', 'arXiv and PubMed from the offline mirror'], ['Indexed', '186 new abstracts']], ['Offline library, arXiv and PubMed'], ['Open offline knowledge', '#/command/knowledge']],
    [0, '1:40 AM', 'recruiter', 'codex', 'cancel', 'Cancelled the Handshake scan because the saved sign-in expired',
      [['Opened', 'Handshake job search'], ['Got', 'a sign-in page instead of results'], ['Stopped', 'agents never sign in for you, so Recruiter skipped this board']], ['Handshake (not signed in)'], ['Open connection health', '#/connectors/health']],
    [0, '1:00 AM', 'recruiter', 'codex', 'done', 'Found 4 new internship postings on 9 boards',
      [['Ran', 'codex exec "nightly board scan"'], ['Matched', '4 postings to quant and fintech, Austin, NYC or remote']], ['Career/Internships/postings.md'], ['Open Career office', '#/agents/b-career']],
    [0, '12:05 AM', 'librarian', 'gen', 'done', 'Filed 38 notes from Monday',
      [['Read', 'Monday’s daily note and 6 chats'], ['Filed', '38 notes into 7 folders']], ['Obsidian vault, 38 notes'], ['Open Helios HQ', '#/agents/b-hq']],
    [-1, '10:05 PM', 'scribe', 'cc', 'pause', 'Paused by you from Agent city, after 640 words of Results',
      [['Paused', 'with the pause control on Scribe’s desk'], ['Saved', 'the draft so tonight’s 9:00 PM run picks up there']], ['Research/Paper/results.docx'], ['Open Research lab', '#/agents/b-research']],
    [-1, '9:48 PM', 'scribe', 'cc', 'done', 'Added 640 words to the Results section',
      [['Read', '2 comments from Dr. Reyes on Methods'], ['Wrote', '640 words, now 1,980 of 3,000']], ['Research/Paper/results.docx'], ['Open Research', '#/pillars/professional%3AResearch']],
    [-1, '7:30 PM', 'helios', 'gen', 'done', 'Drafted a 12 week triathlon base plan in chat',
      [['Read', 'your training log and the Dec 6 marathon block'], ['Wrote', 'swim and bike sessions around the long runs']], ['Wellness/Training/tri-base.md'], ['Open chat', '#/chats/chat-tri']],
    [-1, '4:40 PM', 'scout', 'cc', 'done', 'Weekly market scan: 3 new brands to watch',
      [['Searched', '18 streetwear brands'], ['Wrote', 'price, fabric and drop cadence']], ['VYCE-Solace/market-scan.md'], ['Open VYCE / Solace', '#/projects/p-clothing']],
    [-1, '2:05 PM', 'ledger', 'oc', 'done', 'Logged the first 2 of 5 heavyweight tee quotes',
      [['Read', 'Northbound Apparel and Fernway Mills replies'], ['Wrote', '$15.90 and $21.80 a unit at 150 pieces']], ['VYCE-Solace/unit-costs.xlsx'], ['Open job', '#/briefing/jobs']],
    [-1, '11:20 AM', 'ledger', 'mcp', 'done', 'Sent quote requests to 5 mills. You approved the emails at 11:18 AM',
      [['Approved', 'by you in the Helios panel'], ['Called', 'gmail.send, 5 messages']], ['Gmail, 5 sent'], ['Open VYCE / Solace', '#/projects/p-clothing'], 'Gmail MCP'],
    [-1, '8:02 AM', 'sync', 'gen', 'done', 'Synced the pdf skill to 4 of 5 tools',
      [['Copied', 'pdf skill v1.4 to Claude Code, Codex, Cursor and Antigravity'], ['Skipped', 'OpenCode, a newer local edit']], ['~/.claude/skills/pdf/', '~/.codex/skills/pdf/'], ['Open Plugins', '#/plugins/overview']],
    [-3, '7:20 PM', 'lister', 'oc', 'fail', 'Photography export stopped at 9 of 23',
      [['Ran', 'export-selects.sh on the October selects'], ['Read', '/Volumes/Photo SSD/2026-10 Selects'], ['Error', 'photo 9: the drive disconnected mid-export'], ['Kept', 'the 8 finished exports; Friday 7:00 AM retries from photo 9']],
      ['Photo SSD, 8 of 23 exported', 'Photography/Selects/'], ['Open job', '#/briefing/jobs']]
  ].map(([d, t, id, tool, out, x, steps, touched, go, via], i) => ({ key: 's' + i, d, t, id, tool, out, x, steps, touched, go, via }));
  H.fixtures.calendar = function () {
  const ev = (id, date, s, e, title, cal, loc = '', notes = '', repeat = 'none') => ({ id, date, s, e, allDay: s == null, title, cal, loc, notes, repeat });
  const SEED = () => [
    ev('rs', '2026-10-20', 600, 660, 'Research sync with Dr. Ana Reyes', 'school', 'Lab 214', 'Bring three highlights for her recommendation letter.'),
    ev('cf', '2026-10-20', 810, 870, 'Career fair prep', 'school', 'Zoom', 'The fair is Thursday. Upload your resume tonight.'),
    ev('er', '2026-10-20', 1080, 1130, 'Easy run, 6 mi', 'training', 'River loop', 'Zone 2, about 9:15 a mile.'),
    ev('lec', '2026-10-19', 570, 645, 'Lecture: Stochastic processes', 'school', 'Hall 3', '', 'weekly'),
    ev('lab', '2026-10-19', 900, 960, 'Lab meeting', 'school', 'Lab 214', '', 'weekly'),
    ev('rr', '2026-10-19', 1050, 1090, 'Recovery run, 4 mi', 'training', 'River loop'),
    ev('lr18', '2026-10-18', 480, 639, 'Long run, 18 mi', 'training', 'Greenway trail', 'Your longest yet, 8:49 a mile.'),
    ev('br', '2026-10-18', 780, 855, 'Brunch with Alex', 'social', 'Juniper Café'),
    ev('pr', '2026-10-18', 1140, 1185, 'Call with Priya', 'social', 'Phone', 'Her PhD applications.'),
    ev('tp', '2026-10-21', 420, 485, 'Tempo run, 8 mi', 'training', 'Track'),
    ev('dn', '2026-10-21', 1170, 1260, 'Dinner with Alex', 'social', 'Osteria Lupa'),
    ev('fair', '2026-10-22', 600, 780, 'Career fair', 'school', 'Student union', 'Six firms on your list.'),
    ev('lp', '2026-10-22', 840, 900, 'Lattice Pay, round 2', 'school', 'Video call'),
    ev('ml', '2026-10-23', null, null, 'Marcus Lee’s birthday', 'social', '', 'Nothing planned yet.'),
    ev('fm', '2026-10-24', 600, 690, 'Farmers market with Alex', 'social', 'Main Street'),
    ev('mom', '2026-10-25', 1080, 1110, 'Call with Mom', 'personal', 'Phone', 'Thanksgiving dates.'),
    ev('lr20', '2026-10-31', 420, 600, 'Long run, 20 mi', 'training', 'Greenway trail', 'First 20-mile peak.'),
    ev('lr20b', '2026-11-14', 420, 600, 'Long run, 20 mi', 'training', 'Greenway trail', 'Second 20-mile peak.'),
    ev('paper', '2026-11-15', null, null, 'Paper draft due', 'school', '', 'To Dr. Reyes.'),
    ev('tg', '2026-11-26', null, null, 'Thanksgiving with family', 'personal', 'Home'),
    ev('mar', '2026-12-06', null, null, 'Marathon', 'training', '', 'Goal under 3:45.')
  ];
  const PROPS = () => [
    { id: 'p-lr', agent: 'Herald', why: 'Your plan has 19 miles on Saturday. Starting at 7:00 gets you back before the farmers market.',
      ev: ev('lr19', '2026-10-24', 420, 590, 'Long run, 19 mi', 'training', 'Greenway trail', 'Last 3 miles at goal pace.') },
    { id: 'p-cn', agent: 'Recruiter', why: 'Chris Novak asked for times next week. You are free Tuesday after 2:00 PM.',
      ev: ev('cn', '2026-10-27', 840, 870, 'Call with Chris Novak, Kestrel Partners', 'school', 'Video call', 'Summer quant research internship.') }
  ];
    return {events: SEED(), proposals: PROPS()};
  };
  H.fixtures.projects = function () {
  const P = {};

  P['p-helios'] = {
    id: 'p-helios', name: 'Helios', icon: 'command', status: ['Building', 'run'],
    line: 'Your personal AI hub on the Mac Studio, on phase 4 of 7.',
    nextRun: 'Triage at 10:00, then Herald at 5:30 AM',
    ctx: 'Helios, this app. 7-phase build order; phases 1 to 3 done, phase 4 (Social pillar) 70%; targets: phase 5 Nov 20, phase 6 Jan 2027, phase 7 Mar 2027. Helios HQ agents: Herald, Librarian, Sync, Triage.',
    building: ['b-hq', 'Helios HQ'],
    agents: [
      { n: 'Sync', role: 'Configs', s: 'need', task: 'Wants to install the Google Calendar MCP in Cursor' },
      { n: 'Librarian', role: 'Vault', s: 'run', task: 'Organizing the Obsidian vault, 214 notes filed today' },
      { n: 'Herald', role: 'Briefing', s: 'sched', when: '5:30 AM', task: 'Writes the morning briefing every day' },
      { n: 'Triage', role: 'Inbox', s: 'sched', when: 'Every 15 min', task: 'Sorts the inbox, next run at 10:00' }
    ],
    steps: [
      ['Wire Recruiter into the Jobs page', false],
      ['Finish last-seen tracking for the Social pillar', false],
      ['Write the agent job schema for phase 5', false],
      ['Index Project Gutenberg in Kiwix', true]
    ],
    notes: [
      ['Helios build plan', 'Edited today at 8:12 AM', 'The 7-phase build order.'],
      ['Vault structure', 'From Librarian, yesterday', ''],
      ['Agent city design', 'Edited Oct 11', 'Buildings, agents and schedules.'],
      ['Voice: model shortlist', 'Edited Oct 3', 'Whisper large for listening, a local voice model for speaking.']
    ],
    files: [
      ['helios-prototype.html', '412 KB', 'Edited today', 'globe'],
      ['mcp-configs.json', '14 KB', 'From Sync, today', 'settings'],
      ['vault-structure.canvas', '96 KB', 'From Librarian, yesterday', 'grid'],
      ['orb-v5.html', '38 KB', 'Locked Oct 8', 'sun']
    ],
    phases: [
      ['Brain, vault and app shell', 'done', 'Done Aug 14', 'Obsidian vault, memory and this window'],
      ['Local AI and offline knowledge', 'done', 'Done Sep 6', 'Helios General (Flash Next), Whisper and 7 offline libraries'],
      ['Morning briefing', 'done', 'Done Sep 28', 'Herald writes it at 5:30 AM'],
      ['Social pillar', 'now', '70%', 'People, birthdays and last seen'],
      ['Agent jobs and tool hub', 'next', 'Target Nov 20', 'Agent city and 5 coding tools in sync'],
      ['Other pillars and projects', 'later', 'Target Jan 2027', 'Professional, Romantic, Financial, Wellness'],
      ['Voice', 'later', 'Target Mar 2027', 'Talk to Helios through the orb, from any room']
    ]
  };

  P['p-resale'] = {
    id: 'p-resale', name: 'Sneaker resale', icon: 'archive', status: ['Ended April 2024', 'sched'],
    line: 'Resold running and lifestyle sneakers for 14 months.',
    ctx: 'Past side hustle, March 2023 to April 2024. $2,860 net profit on 61 pairs. Ended when fees rose and margins fell to about $20 a pair.',
    span: 'Mar 2023 to Apr 2024', start: [2, 2023],
    monthly: [80, 140, 210, 160, 230, 310, 190, 260, 420, 180, 240, 190, 140, 110],
    read: [['$2,860', 'net profit'], ['61', 'pairs sold'], ['$47', 'average per pair'], ['$16', 'per hour', 'About 180 hours']],
    ledger: [['Sales', 11940], ['Pairs bought', -7860], ['Platform fees and shipping', -1220]],
    retro: [
      ['What worked', 'Buying sizes 8 to 9.5 in running silhouettes I already knew. Those sold within a week, while hyped pairs sat for a month.'],
      ['What I learned', 'Track every cost from day one; fees took 10% before I noticed. Small, steady margins beat chasing hyped drops.'],
      ['Why it ended', 'Platform fees went up and hyped drops sold out to bots in seconds. By spring 2024 margins were down to about $20 a pair, and marathon training needed my weekends.']
    ],
    carry: ['Photography Business', 'p-photo', 'Reuse the product-photo setup and the habit of tracking every cost.'],
    notes: [
      ['Resale retro', 'Written May 2, 2024', ''],
      ['Pricing sheet', 'Last edited Apr 2024', 'Cost, fees and profit per pair.'],
      ['Size and model notes', 'Last edited Feb 2024', '']
    ]
  };

  P['p-tutor-past'] = {
    id: 'p-tutor-past', name: 'Calc tutoring', icon: 'archive', status: ['Ended December 2024', 'sched'],
    line: 'Tutored Calculus I and II for three semesters, mostly first-year students.',
    ctx: 'Past side hustle, September 2023 to December 2024. $4,130 from 124 hours, 9 students: 42 hours at $30 in fall 2023, then 82 hours at $35 from January 2024. Ended when Daniel joined Dr. Ana Reyes’s research lab.',
    span: 'Sep 2023 to Dec 2024', start: [8, 2023],
    monthly: [175, 315, 350, 420, 280, 385, 350, 455, 280, 0, 0, 0, 245, 350, 420, 105],
    read: [['$4,130', 'earned'], ['124', 'hours'], ['9', 'students'], ['$33', 'average per hour', '$30, then $35 from Jan 2024']],
    ledger: [['Fall 2023', 1260], ['Spring 2024', 1750], ['Fall 2024', 1120]],
    retro: [
      ['What worked', 'Referrals from my first two students filled the calendar by October. Weekly sets of five problems beat long cram sessions.'],
      ['What I learned', 'Explaining a proof out loud is the fastest way to find the gap in my own understanding. Charging per term cut no-shows to almost zero.'],
      ['Why it ended', 'I joined Dr. Ana Reyes’s research lab in January 2025, and lab hours took the evenings I used to tutor in.']
    ],
    carry: ['Ivy West', 'p-tutor', 'Reuse the problem bank and the habit of explaining one idea at a time.'],
    notes: [
      ['Tutoring retro', 'Written Dec 20, 2024', ''],
      ['Problem set bank', 'Last edited Dec 2024', '64 problems, tagged by topic.'],
      ['Student list', 'Last edited Nov 2024', '']
    ]
  };

  const ACTIVE = ['p-clothing', 'p-tutor', 'p-roblox', 'p-drone', 'p-brand', 'p-faceless', 'p-books', 'p-photo', 'p-posting', 'p-helios'];
  const CONCEPTS = [
    ['Old Habits', 'never die'], ['Blank Theory', 'nothing is permanent'],
    ['Vanta Club', 'Not For Everyone'], ['Lowlife Society', ''], ['Halo District', ''],
    ['AFTERHOURS', ''], ['False Idols', ''], ['No Saints', ''], ['Monochrome', ''], ['ATELIER ZERO', '']
  ];
  function project(id, name, icon, stage, line, next, steps, notes, files, extra) {
    P[id] = Object.assign({ id, name, icon, status: [stage, 'run'], line, next,
      ctx: name + '. ' + line + ' Next: ' + next + '.',
      building: null, agents: [], noAgents: 'Choose a repeatable task for Helios to help with ' + name + '.',
      steps: steps.map(t => [t, false]),
      notes: notes.map(([t, c]) => [t, 'Project reference', c]),
      files: files.map(([t, c, ic]) => [t, 'Draft', c, ic || 'note'])
    }, extra || {});
  }
  project('p-clothing', 'VYCE / Solace', 'shirt', 'Brand direction',
    'A clothing line taking shape. Compare VYCE and Solace, explore the names, and build the first collection.',
    'Choose a brand direction and shortlist a name',
    ['Choose between VYCE and Solace', 'Shortlist a collection name', 'Build the first capsule moodboard', 'Request heavyweight tee samples'],
    [['Brand direction', 'VYCE explores sharper streetwear. Solace explores quieter everyday essentials. Both directions are open.'], ['First capsule', 'Start with a heavyweight tee, a relaxed hoodie and a cap. Set the palette after the brand direction is chosen.'], ['Name exploration', 'Keep the ten concepts together while comparing names and taglines.']],
    [['brand-directions.canvas', 'VYCE and Solace references', 'grid'], ['first-capsule.md', 'Initial product brief'], ['supplier-shortlist.csv', 'Sample suppliers', 'chart']],
    { building: ['b-clothing', 'VYCE / Solace'], nextRun: 'Sketch, Thu 9:00 PM',
      agents: [{n:'Scout',role:'Brand research',s:'run',task:'Comparing streetwear positioning and first-drop pricing',pct:64}, {n:'Ledger',role:'Supplier quotes',s:'run',task:'Comparing heavyweight tee and hoodie samples',pct:60,steps:5}, {n:'Sketch',role:'Collection concepts',s:'sched',when:'Thu 9:00 PM',task:'Explores the first capsule after the direction is chosen'}] });
  project('p-tutor', 'Ivy West', 'book', 'Intake',
    'A tutoring service built around clear learning plans, focused sessions and steady student progress.',
    'Finalize the student intake and lesson format',
    ['Finalize the student intake questions', 'Choose the first subjects to offer', 'Prepare a diagnostic lesson', 'Set the weekly session availability'],
    [['Ivy West service brief', 'A tutoring service with individual learning plans, a short diagnostic and consistent weekly sessions.'], ['Lesson structure', 'Start with a recap, work through one concept together, then let the student solve a fresh problem.']],
    [['ivy-west-intake.md', 'Student goals and availability'], ['diagnostic-lesson.pdf', 'First-session worksheet'], ['lesson-planner.xlsx', 'Weekly preparation', 'chart']]);
  project('p-roblox', 'Roblox Games', 'grid', 'Prototype',
    'A development workspace for game ideas, playable loops and feedback from the next playtest.',
    'Make the first core loop playable',
    ['Finish the first playable core loop', 'Test the tutorial with a new player', 'Balance the first five minutes', 'Prepare a small playtest'],
    [['Game ideas', 'Compare an obstacle course, a social hangout and a tycoon concept. Prototype one core loop before expanding.'], ['Playtest notes', 'Watch where a new player pauses. Record unclear objectives, friction and the first moment they want to play again.']],
    [['core-loop.md', 'Prototype goals'], ['playtest-checklist.md', 'Feedback prompts'], ['asset-list.csv', 'Environment and interface assets', 'grid']]);
  project('p-drone', 'Drone', 'plane', 'Flight plan',
    'Flight practice, shot planning and an organized library of aerial footage.',
    'Prepare the next practice flight',
    ['Choose the next practice location', 'Check the flight area and conditions', 'Charge batteries and clear the memory card', 'Practice a slow reveal and orbit'],
    [['Flight checklist', 'Review the location, conditions, equipment and return-to-home setup before each session.'], ['Aerial shot library', 'Build confidence with a reveal, a slow orbit and a steady tracking shot. Keep notes on camera settings after each flight.']],
    [['preflight-checklist.md', 'Equipment preparation'], ['aerial-shot-list.md', 'Practice sequence'], ['flight-log.csv', 'Flight sessions', 'chart']]);
  project('p-brand', 'Personal Brand', 'user', 'Positioning',
    'A home for your voice, public presence and the work you choose to share.',
    'Write the positioning statement',
    ['Write a one-sentence positioning statement', 'Choose three content pillars', 'Refresh the profile bio', 'Publish the first build-in-public update'],
    [['Positioning', 'Share the projects you build, what you learn and the process behind the work. Keep the voice consistent across channels.'], ['Content pillars', 'Building in public, learning and creative work are the starting pillars. Review them after the first month.']],
    [['brand-voice.md', 'Voice and writing references'], ['content-calendar.csv', 'Draft publishing calendar', 'calendar'], ['profile-bio.md', 'Profile copy']]);
  project('p-faceless', 'Faceless Reels + Instagram', 'video', 'Production',
    'Two faceless content channels sharing a production workflow, from the first hook to the final edit.',
    'Finish the first batch of short-form content',
    ['Choose a niche for each channel', 'Write three short-form hooks', 'Build the caption and editing template', 'Prepare the first weekly batch'],
    [['Channel directions', 'Faceless Reels and Faceless Instagram share research and editing resources while keeping separate content plans.'], ['Production workflow', 'Research, write, voice, edit, review, then schedule. Save reusable source links and caption treatments.']],
    [['hooks-and-scripts.md', 'Short-form script drafts'], ['editing-template.md', 'Captions, audio and pacing'], ['content-queue.csv', 'Channel production queue', 'chart']]);
  project('p-books', 'Amazon AI Books', 'book', 'Outline',
    'An AI-assisted publishing workspace for book research, manuscripts, editorial review and release preparation.',
    'Finish the first book outline',
    ['Choose the first book concept', 'Complete the chapter outline', 'Review the first draft for accuracy and originality', 'Prepare the cover and publishing checklist'],
    [['Publishing brief', 'Use AI to support research and drafting. Review every manuscript, source and illustration before release.'], ['Editorial checklist', 'Check the structure, factual claims, originality, consistency and reading experience. Keep publication details with the title.']],
    [['book-01-outline.md', 'Chapter outline'], ['editorial-checklist.md', 'Manuscript review'], ['cover-brief.md', 'Cover direction']]);
  project('p-photo', 'Photography Business', 'camera', 'Portfolio',
    'A photography studio workspace for inquiries, shoots, client galleries and delivery.',
    'Build the portfolio and define the first packages',
    ['Choose the first portfolio images', 'Define portrait and brand packages', 'Prepare the client inquiry form', 'Build a shoot-to-delivery checklist'],
    [['Studio brief', 'Start with portraits and personal brand sessions. Keep booking, preparation, gallery review and delivery in one workflow.'], ['Client experience', 'Confirm the brief, plan the shoot, share a proof gallery and deliver the selected edits.']],
    [['portfolio-selects', 'Image selection folder', 'folder'], ['client-inquiry.md', 'Session brief'], ['session-packages.md', 'Package drafts']],
    { building: ['b-print', 'Photography Business'], nextRun:'Lister, Fri 7:00 AM',
      agents:[{n:'Builder',role:'Portfolio website',s:'run',task:'Building the photography portfolio and inquiry page',pct:58,steps:7,meta:'Step 4 of 7, review at step 5'}, {n:'Lister',role:'Gallery SEO',s:'sched',when:'Fri 7:00 AM',task:'Prepares gallery titles and image descriptions'}] });
  project('p-posting', 'Posting', 'pen', 'Setup',
    'Long-form writing published to Medium, Substack and LinkedIn from one draft, adapted for each platform.',
    'Pick the first three topics and set the cadence',
    ['Set up the Medium, Substack and LinkedIn profiles', 'Choose three topics for the first month', 'Write the first long-form post', 'Adapt it for each platform and schedule it'],
    [['Platforms', 'Substack is the home base and the email list. Medium republishes for reach. LinkedIn gets a shorter native version that links back.'], ['Cadence', 'One long post a week, cross-posted within two days. Nothing publishes without your review.']],
    [['post-01-draft.md', 'First long-form draft'], ['platform-checklist.md', 'Formatting per platform'], ['posting-calendar.csv', 'Weekly schedule', 'calendar']]);
  P['p-helios'].name = 'Project HELIOS';
  P['p-helios'].next = 'Finish the Social pillar';

  /* Project-specific workspaces share the shell's controls and data language. */
    return {P, ACTIVE, CONCEPTS};
  };
  H.fixtures.chats = [{'id': 'chat-print', 'title': 'Photography portfolio', 'sub': 'Today from 9:10 AM. Builder is running it in Claude Code.'}, {'id': 'chat-intern', 'title': 'Internship research', 'sub': 'Today from 9:29 AM. Recruiter is searching in Codex.'}, {'id': 'chat-tri', 'title': 'Triathlon base plan', 'sub': 'Sat, Oct 17. A plan for the spring sprint triathlon.'}];
  H.fixtures.mail = [
    { id: 'chris', from: 'Chris Novak', when: 'Mon 6:12 PM', subj: 'Times to chat next week?', urgent: true, due: 'Reply before noon',
      sum: 'Recruiter at Kestrel Partners. He’d like two 30-minute slots next week to talk about their summer quant research internship.',
      draft: 'Hi Chris,\n\nThanks for reaching out, I’d love to talk. Tuesday, Oct 27 or Thursday, Oct 29 after 2:00 PM both work for me, by video or phone.\n\nBest,\nDaniel' },
    { id: 'reyes', from: 'Dr. Ana Reyes', when: 'Mon 9:40 PM', subj: 'Your recommendation letter', urgent: true, due: 'Reply before noon',
      sum: 'She’s writing your letter this week and wants three highlights from your time in the lab, plus your first deadline.',
      draft: 'Hi Dr. Reyes,\n\nThank you again for writing this. Three highlights: I built the data pipeline for the sleep cohort study, co-authored the poster with Taylor Kim, and drafted the methods section of our paper. My first deadline is Nov 1. I’ll bring the full list to our sync at 10.\n\nBest,\nDaniel' },
    { id: 'career', from: 'Career Center', when: 'Mon 4:05 PM', subj: 'Upload your resume before Thursday’s fair', due: 'Due tonight at 11:59 PM', hand: true,
      sum: 'Employers see resumes before the fair. Tailor can fit yours to the 6 firms on your list.' },
    { id: 'etsy', from: 'Hannah Cole, Etsy', when: 'Sun 8:31 PM', subj: 'Custom print of the Bear Creek trail?', due: 'Reply by Wednesday',
      sum: 'A buyer wants an 18 × 24 print of a trail that isn’t in your shop, as a gift by Nov 20. Lister suggests $58.',
      draft: 'Hi Hannah,\n\nThanks for asking! I can make an 18 × 24 print of the Bear Creek trail for $58 and ship it by Nov 13, so it arrives well before the 20th. I’ll send you a proof by Friday.\n\nDaniel' },
    { id: 'mom', from: 'Mom', when: 'Sat 7:15 PM', subj: 'Thanksgiving dates?', due: 'Reply today',
      sum: 'Dad wants to book your flight this week. She also sent photos of the kitchen remodel.',
      draft: 'Hi Mom!\n\nI can fly in Wednesday the 25th after my last class and head back Sunday the 29th. Tell Dad thank you. The kitchen looks amazing.\n\nLove,\nDaniel' }
  ];
  H.fixtures.connectors = [
    { id: 'garmin', name: 'Garmin Connect', logo: 'Ga', what: 'Runs, heart rate, sleep and training load from the watch', pillars: ['wellness'], access: 'Read-only', tier: 'local',
      last: '2 days ago', next: 'Paused', expiry: 'Expired Oct 21', err: [0, 0, 0, 0, 0, 3, 4], need: 'Token expired 2 days ago' },
    { id: 'plaid-bank', name: 'Plaid: bank accounts', logo: 'Pl', what: 'Chase checking and Ally savings. Balances and transactions', pillars: ['financial'], access: 'Read-only', tier: 'local', money: true,
      last: '6:02 AM', next: 'Every 6 hours', expiry: 'No expiry', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'plaid-cards', name: 'Plaid: credit cards', logo: 'Pl', what: 'Chase and Amex statement balance and due date, through Plaid Liabilities', pillars: ['financial'], access: 'Read-only', tier: 'local', money: true,
      last: '6:02 AM', next: 'Every 6 hours', expiry: 'No expiry', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'plaid-invest', name: 'Plaid: investments', logo: 'Pl', what: 'Fidelity holdings through Plaid Investments, with your manual cost-basis overrides', pillars: ['financial'], access: 'Read-only', tier: 'local', money: true,
      last: '6:02 AM', next: 'Every 6 hours', expiry: 'No expiry', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'health', name: 'Apple Health', logo: 'health', what: 'Steps, sleep, HRV and workouts through Health Auto Export', pillars: ['wellness'], access: 'Read-only', tier: 'local',
      last: '9:40 AM', next: 'Every hour', expiry: 'Local, no token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'strava', name: 'Strava', logo: 'strava', what: 'Activities, segments and your running groups', pillars: ['wellness', 'social'], access: 'Read-only', tier: 'local',
      last: '9:12 AM', next: 'After each upload', expiry: 'Refreshes itself', err: [0, 0, 1, 0, 0, 0, 0] },
    { id: 'imessage', name: 'iMessage', logo: 'imessage', what: 'Who you talk to and when, read on this Mac only', pillars: ['social'], access: 'Read-only', tier: 'local',
      last: 'Live', next: 'Live', expiry: 'Local, no token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'contacts', name: 'Apple Contacts', logo: 'contacts', what: 'Names, birthdays and how you know people', pillars: ['social'], access: 'Read-only', tier: 'local',
      last: '8:00 AM', next: 'Daily, 8:00 AM', expiry: 'Local, no token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'obsidian', name: 'Obsidian vault', logo: 'Ob', what: 'Notes, memory and briefings in ~/Helios/Vault', pillars: ['briefing', 'projects'], access: 'Writes with approval', tier: 'local',
      last: 'Live', next: 'Live', expiry: 'Local, no token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'gmail', name: 'Gmail', logo: 'gmail', what: 'Inbox triage and drafts. Never sends without you', pillars: ['briefing', 'professional'], access: 'Read-only', tier: 'summary',
      last: '9:44 AM', next: 'Every 5 min', expiry: 'Refreshes itself', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'gcal', name: 'Google Calendar', logo: 'gcal', what: 'Events, travel time and free blocks', pillars: ['briefing', 'social', 'professional'], access: 'Read + write (your edits)', tier: 'summary',
      last: '9:44 AM', next: 'Every 5 min', expiry: 'Refreshes itself', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'github', name: 'GitHub', logo: 'GH', what: 'Issues, pull requests and commits for Project HELIOS and photography', pillars: ['projects', 'professional'], access: 'Read-only', tier: 'cloud',
      last: '9:30 AM', next: 'Every 15 min', expiry: 'Jan 14, 2027', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'linkedin', name: 'LinkedIn export', logo: 'in', what: 'Your profile, positions and connections from the data export', pillars: ['professional'], access: 'Read-only', tier: 'cloud',
      last: 'Oct 1', next: 'Manual export', expiry: 'No token', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'etsy', name: 'Etsy', logo: 'Et', what: 'Archived store orders, views and listing stats', pillars: ['projects', 'financial'], access: 'Read-only', tier: 'cloud',
      last: '9:00 AM', next: 'Every hour', expiry: 'Dec 30', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'youtube', name: 'YouTube Analytics', logo: 'youtube', what: 'Views, watch time and subscribers for your channel', pillars: ['projects'], access: 'Read-only', tier: 'cloud',
      last: '7:00 AM', next: 'Daily, 7:00 AM', expiry: 'Refreshes itself', err: [0, 0, 0, 1, 0, 0, 0] },
    { id: 'claude', name: 'Claude', logo: 'Cl', what: 'Cloud model for drafting, research and coding agents', pillars: ['projects', 'professional'], access: 'Subscription', tier: 'cloud',
      last: '9:41 AM', next: 'On use', expiry: 'Renews Nov 8', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'codex', name: 'Codex', logo: 'Cx', what: 'Coding agents for Photography Business and Project HELIOS', pillars: ['projects'], access: 'Subscription', tier: 'cloud',
      last: '9:20 AM', next: 'On use', expiry: 'Renews Nov 12', err: [0, 0, 0, 0, 0, 0, 0] },
    { id: 'tailscale', name: 'Tailscale', logo: 'tailscale', what: 'Reach the Mac Studio from your phone and laptop', pillars: [], access: 'Read-only', tier: 'cloud',
      last: 'Live', next: 'Live', expiry: 'Key expires Mar 3, 2027', err: [0, 0, 0, 0, 0, 0, 0] }
  ];
  H.fixtures.tools = [
    { g: 'Instruction files', id: 'agents-md', name: 'Global instructions', sub: 'AGENTS.md', kind: 'Instruction file', st: ['ok', 'diff', 'ok', 'ok', 'ok'], upd: 'Oct 18',
      what: 'The rules every coding tool follows: stage changes but never commit or push, ask before production deploys, write UI copy in sentence case.',
      paths: ['~/.claude/CLAUDE.md', '~/.codex/AGENTS.md', '~/.cursor/rules/global.mdc', '~/.gemini/GEMINI.md', '~/.config/opencode/AGENTS.md'],
      diff: ['Codex copy from Oct 2', [[' ', '## Git'], ['-', 'Commit when a task is done.'], ['+', 'Stage changes with git add. Never commit or push;'], ['+', 'Daniel reviews and commits himself.'], [' ', '## Deploys'], ['+', 'Ask before any production deploy. Previews are fine.']]] },
    { g: 'Instruction files', id: 'helios-md', name: 'Helios repo', sub: 'helios/AGENTS.md', kind: 'Instruction file', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 15',
      what: 'Project rules for this app: the Flight deck design system, the locked orb renderer, and how sections plug into the shell.',
      paths: ['helios/CLAUDE.md', 'helios/AGENTS.md', 'helios/.cursor/rules/helios.mdc', 'helios/GEMINI.md', 'helios/AGENTS.md'] },
    { g: 'Instruction files', id: 'print-md', name: 'Photography repo', sub: 'photography/AGENTS.md', kind: 'Instruction file', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 20',
      what: 'Rules for the photography portfolio and client booking page: static site on Vercel, previews only until you say ship.',
      paths: ['photography/CLAUDE.md', 'photography/AGENTS.md', 'photography/.cursor/rules/shop.mdc', 'photography/GEMINI.md', 'photography/AGENTS.md'] },
    { g: 'Skills', id: 'frontend-design', name: 'frontend-design', sub: 'v2.3', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 12',
      what: 'Design guidance for building interfaces with a clear point of view instead of template defaults.' },
    { g: 'Skills', id: 'pdf', name: 'pdf', sub: 'v1.4', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'diff'], upd: 'Oct 9',
      what: 'Reads, fills and exports PDFs, including form fields and tables.',
      diff: ['OpenCode copy, v1.2', [['-', 'version: 1.2.0'], ['+', 'version: 1.4.0'], [' ', 'Extract tables page by page.'], ['+', 'Fill form fields one by one and flatten on export.']]] },
    { g: 'Skills', id: 'docx', name: 'docx', sub: 'v1.1', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Sep 28', what: 'Creates and edits Word documents with tracked changes.' },
    { g: 'Skills', id: 'obsidian-notes', name: 'obsidian-notes', sub: 'v0.9', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 17', what: 'Writes notes into the Helios vault with the right links, tags and folders.' },
    { g: 'Skills', id: 'resume-tailor', name: 'resume-tailor', sub: 'v1.0', kind: 'Skill', st: ['ok', 'ok', 'ok', 'miss', 'ok'], upd: 'Oct 14', what: 'Tailors your fall 2026 resume to a posting without inventing experience. Tailor uses it.' },
    { g: 'Skills', id: 'etsy-seo', name: 'gallery-seo', sub: 'v0.4', kind: 'Skill', st: ['ok', 'miss', 'ok', 'ok', 'ok'], upd: 'Oct 16', what: 'Writes gallery titles, alt text and descriptions for the photography portfolio. Lister uses it.' },
    { g: 'Skills', id: 'race-plan', name: 'race-plan', sub: 'v0.6', kind: 'Skill', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 1', what: 'Builds training blocks around the Dec 6 marathon and the spring sprint triathlon.' },
    { g: 'MCP servers', id: 'obsidian', name: 'Obsidian vault', sub: 'Local', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'diff', 'ok'], upd: 'Oct 11',
      what: 'Lets each tool search and write notes in the Helios vault on the Mac Studio.',
      diff: ['Antigravity copy', [[' ', '"obsidian": {'], ['-', '  "vault": "~/Documents/Obsidian/Old vault",'], ['+', '  "vault": "~/Helios/Vault",'], [' ', '  "readOnly": false']]] },
    { g: 'MCP servers', id: 'gcal', name: 'Google Calendar', sub: 'Remote', kind: 'MCP server', st: ['ok', 'ok', 'wait', 'ok', 'ok'], upd: 'Oct 20',
      what: 'Reads and creates calendar events. Sync asked at 9:22 AM to install it in Cursor and is waiting on you.' },
    { g: 'MCP servers', id: 'gmail', name: 'Gmail', sub: 'Remote', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Oct 3', what: 'Reads mail and writes drafts. It never sends without you.' },
    { g: 'MCP servers', id: 'github', name: 'GitHub', sub: 'Remote', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Sep 30', what: 'Issues, pull requests and repo search for Project HELIOS and photography.' },
    { g: 'MCP servers', id: 'files', name: 'Mac Studio files', sub: 'Local', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'ok', 'ok'], upd: 'Sep 30', what: 'Read and write access to ~/Projects and ~/Helios on the Mac Studio.' },
    { g: 'MCP servers', id: 'kiwix', name: 'Offline library', sub: 'Local', kind: 'MCP server', st: ['ok', 'ok', 'ok', 'miss', 'ok'], upd: 'Oct 6', what: 'Searches Wikipedia, Stack Overflow, DevDocs and the other Kiwix libraries without the internet.' }
  ];
  H.fixtures.training = [
    { k: 'Swim', unit: 'yd', wk: [2400, 3000, 1800, 3200, 3600, 1800], now: 0, plan: 1800, note: '1:58 per 100 yd', next: 'First swim Thu', race: '750 m' },
    { k: 'Bike', unit: 'mi', wk: [18, 0, 22, 20, 24, 22], now: 0, plan: 20, note: '16.8 mph average', next: 'Ride Sun', race: '20 km' },
    { k: 'Run', unit: 'mi', wk: [30, 35, 26, 37, 38, 42], now: 4, plan: 44, note: 'Marathon block', next: 'Run tonight', race: '5 km' }
  ];
  H.fixtures.accounts = [{id:'fidelity-brokerage',name:'Fidelity brokerage',currency:'USD',cash:1381.02}];
  // Search and Settings must see mock records before their owning sections are opened.
  if (H.auth.mock()) {
    for (const type of ['runs', 'transactions', 'accounts', 'cards', 'holdings', 'tools', 'connectors', 'training']) {
      H.data.collection(type, H.fixtures[type]);
    }
  }
})();
