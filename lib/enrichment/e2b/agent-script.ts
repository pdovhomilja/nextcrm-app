/** What a job tells the agent. Every key is required, so a job that forgets one does not compile. */
export interface AgentEnv {
  ANTHROPIC_API_KEY: string;
  COMPANY_NAME: string;
  COMPANY_WEBSITE: string;
  TARGET_EMAIL: string;
  TARGET_NAME: string;
  KNOWN_DOMAIN: string;
  /** Names of the target's fields to look for, comma-separated; empty = none. */
  WANTED_FIELDS: string;
  /** Whether to look for people: the named person and the management. */
  WANT_CONTACTS: "yes" | "";
}

/** Returns the complete Node.js enrichment agent script as a string, with the
 *  environment to run it in. All runtime values are read from process.env
 *  inside the script — nothing is interpolated into the script source, which
 *  prevents script-injection via user-controlled strings (backticks, ${...}, etc.).
 */
export function agentRun(env: AgentEnv): { script: string; envs: Record<string, string> } {
  // By name: anything else in the event stays out of the sandbox.
  const { ANTHROPIC_API_KEY, COMPANY_NAME, COMPANY_WEBSITE, TARGET_EMAIL, TARGET_NAME, KNOWN_DOMAIN, WANTED_FIELDS, WANT_CONTACTS } = env;
  return { script: agentScript(), envs: { ANTHROPIC_API_KEY, COMPANY_NAME, COMPANY_WEBSITE, TARGET_EMAIL, TARGET_NAME, KNOWN_DOMAIN, WANTED_FIELDS, WANT_CONTACTS } };
}

function agentScript(): string {
  return `
import Anthropic from '@anthropic-ai/sdk';
import { execFileSync } from 'child_process';
import dns from 'dns';

const companyName    = process.env.COMPANY_NAME    || '';
const companyWebsite = process.env.COMPANY_WEBSITE || '';
const email          = process.env.TARGET_EMAIL    || '';
const targetName     = process.env.TARGET_NAME     || '';
const knownDomain    = process.env.KNOWN_DOMAIN    || '';
const wantedFields   = (process.env.WANTED_FIELDS  || '').split(',').filter(Boolean);
const wantContacts   = Boolean(process.env.WANT_CONTACTS);

const domainInstruction = companyWebsite
  ? \`The company website is known: \${companyWebsite}. Open it directly — do not search for the domain.\`
  : knownDomain
  ? \`Derive the company domain from the email: \${knownDomain}. Open https://\${knownDomain} directly.\`
  : \`Search for "\${companyName} official website" to discover the company domain.\`;

// The research steps name only what is wanted.
const named = (labels) => Object.keys(labels).filter((name) => wantedFields.includes(name)).map((name) => labels[name]).join(', ');
const companyFacts = named({ description: 'description', industry: 'industry', employees: 'employee count', city: 'HQ city' });
const wantPhone = wantedFields.includes('company_phone');
const scanFor = [
  wantContacts && 'Any email address (look for "mailto:" links, "@" patterns)',
  wantPhone && 'Any phone number (look for "tel:", "+1", area codes, formatted numbers)',
  companyFacts && 'Company ' + companyFacts,
  named({ social_linkedin: 'LinkedIn company URL (linkedin.com/company/...)', social_x: 'Twitter/X URL' }),
].filter(Boolean);
const reach = [wantPhone && 'phone', wantContacts && 'email'].filter(Boolean);

const steps = [
  domainInstruction,
  scanFor.length
    ? 'Use browser_open to navigate to the company website, then browser_get_text to read the full page text. Scan carefully for:' + scanFor.map((line) => '\\n   - ' + line).join('')
    : 'Use browser_open to navigate to the company website and confirm that it belongs to the company.',
  reach.length && \`If the homepage lacks \${reach.join(' or ')}, open the /contact or /about page with browser_open, then browser_get_text again. These pages almost always have \${reach.join(' and ')}.\`,
  wantContacts && \`Use web_search to find C-level contacts: query "CEO OR CTO OR CFO OR CMO OR \\"VP Sales\\" \${companyName} site:linkedin.com".\`,
  wantContacts && 'For each C-level person found in search results, record their name, title, and LinkedIn URL.',
].filter(Boolean).map((step, i) => (i + 1) + '. ' + step).join('\\n');
const personInstruction = wantContacts && targetName ? \`Also specifically find \${targetName}'s job title and LinkedIn URL.\` : '';

const outputFormat = JSON.stringify({
  target: Object.fromEntries(wantedFields.map((name) => [name, 'string or null'])),
  contacts: wantContacts
    ? [{ name: 'string', email: null, title: 'string or null', linkedinUrl: 'string or null', phone: null, source: 'enriched' }]
    : [],
  confidence: { fieldName: 0.9 },
}, null, 2);

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const tools = [
  {
    name: 'browser_open',
    description: 'Navigate to a URL in the browser. Always use full URL with https://.',
    input_schema: { type: 'object', properties: { url: { type: 'string', description: 'Full URL including https://' } }, required: ['url'] },
  },
  {
    name: 'browser_snapshot',
    description: 'Get the accessible text tree of the current page with interactive element refs like @e1, @e2. Use -c flag for compact output.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'browser_get_text',
    description: 'Get the full visible text of the current page. Use this after browser_open to read page content for extracting company info.',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'browser_click',
    description: 'Click an element by its ref from the snapshot (e.g. @e3)',
    input_schema: { type: 'object', properties: { ref: { type: 'string' } }, required: ['ref'] },
  },
  {
    name: 'web_search',
    description: 'Search Google for a query. Opens Google search and returns the results snapshot.',
    input_schema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
  },
];

// The browser gets only what it needs from the environment (never the model key).
function runBrowser(args) {
  try {
    return execFileSync('agent-browser', ['--ignore-https-errors', ...args], {
      encoding: 'utf8',
      timeout: 30000,
      env: { PATH: process.env.PATH, HOME: process.env.HOME },
    });
  } catch (e) {
    return e.stdout || e.stderr || 'error: ' + e.message;
  }
}

// Private, loopback, link-local, CGNAT, benchmarking (198.18.0.0/15),
// multicast, reserved and broadcast (224.0.0.0 and up).
function isBlockedIPv4(host) {
  const parts = host.split('.');
  if (parts.length !== 4 || parts.some((p) => p === '' || isNaN(Number(p)))) return false;
  const [a, b] = parts.map(Number);
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || (a === 198 && (b === 18 || b === 19))
    || a >= 224;
}

// Unspecified, loopback, unique-local, link-local, multicast, and IPv4-mapped
// addresses whose IPv4 part is blocked.
function isBlockedIPv6(address) {
  const a = address.toLowerCase();
  if (a.startsWith('::ffff:')) {
    const v4 = a.slice(7);
    return v4.split('.').length !== 4 || isBlockedIPv4(v4);
  }
  return a === '::' || a === '::1' || /^f[cd]/.test(a) || /^fe[89ab]/.test(a) || a.startsWith('ff');
}

// Only public http(s) pages: no other schemes, no localhost, no IPv6 literals
// (company sites never need them), and every address the hostname resolves to
// must be public.
async function isAllowedUrl(raw) {
  let url;
  try { url = new URL(raw); } catch { return false; }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
  let host = url.hostname.toLowerCase();
  if (host.endsWith('.')) host = host.slice(0, -1);
  if (host === 'localhost' || host.endsWith('.localhost')) return false;
  if (host.startsWith('[')) return false;
  if (isBlockedIPv4(host)) return false;
  let addresses;
  try { addresses = await dns.promises.lookup(host, { all: true }); } catch { return false; }
  return addresses.every(({ address, family }) => (family === 6 ? !isBlockedIPv6(address) : !isBlockedIPv4(address)));
}

async function executeTool(name, input) {
  if (name === 'browser_open') {
    if (!(await isAllowedUrl(input.url))) return 'refused: only public http(s) URLs can be opened';
    return runBrowser(['open', input.url]);
  }
  if (name === 'browser_snapshot') return runBrowser(['snapshot', '-c']);
  if (name === 'browser_get_text') return runBrowser(['get', 'text', 'body']);
  if (name === 'browser_click')    return runBrowser(['click', input.ref]);
  if (name === 'web_search') {
    const url = 'https://www.bing.com/search?q=' + encodeURIComponent(input.query);
    runBrowser(['open', url]);
    return runBrowser(['snapshot', '-c']);
  }
  return 'unknown tool';
}

const systemPrompt = \`You are an expert B2B researcher. Your job is to find all data needed to start outreach to a company.

Known information:
- Company name: \${companyName || 'unknown'}
- Company website: \${companyWebsite || 'not known'}
- Contact email: \${email || 'not known'}
- Contact name: \${targetName || 'not known'}

Research strategy (follow this order):
\${steps}
\${personInstruction}

When you have gathered sufficient data (or exhausted reasonable research steps), output ONLY a valid JSON object in this exact format and nothing else:

\${outputFormat}

Rules:
- Output ONLY the JSON — no explanation, no markdown, no code fences
- Set confidence for any field you are not certain about (0.0 to 1.0)
- Set null for fields you could not find
- Research only what the JSON format asks for; skip steps that do not help with it
- Do not search for information you already have
- If a URL navigation fails (ERR_NAME_NOT_RESOLVED, ERR_CONNECTION_CLOSED, ERR_BLOCKED_BY_CLIENT), do NOT retry the same domain. Move on to the next research step immediately.
- If the company website is unreachable, fall back to web_search to find info about the company.
\`;

async function main() {
  const messages = [{ role: 'user', content: 'Research this company and return the JSON result.' }];

  for (let i = 0; i < 25; i++) {
    const response = await client.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 4096,
      system: systemPrompt,
      tools,
      messages,
    });

    messages.push({ role: 'assistant', content: response.content });

    if (response.stop_reason === 'end_turn') {
      const textBlock = response.content.find(b => b.type === 'text');
      if (textBlock) {
        const text = textBlock.text.trim();
        const jsonMatch = text.match(/\\{[\\s\\S]*\\}/);
        if (jsonMatch) {
          process.stdout.write(jsonMatch[0]);
          process.exit(0);
        }
      }
      process.stderr.write('No JSON in agent response\\n');
      process.exit(1);
    }

    if (response.stop_reason === 'tool_use') {
      const toolResults = {
        role: 'user',
        content: await Promise.all(response.content
          .filter(b => b.type === 'tool_use')
          .map(async b => ({
            type: 'tool_result',
            tool_use_id: b.id,
            content: await executeTool(b.name, b.input),
          }))),
      };
      messages.push(toolResults);
    }
  }

  process.stderr.write('Max iterations reached\\n');
  process.exit(1);
}

main().catch(e => { process.stderr.write(e.message + '\\n'); process.exit(1); });
`.trim();
}
