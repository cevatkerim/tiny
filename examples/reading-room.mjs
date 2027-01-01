const stories = [
  ['/orbit', 'Space', 'Two spacewalks to keep a station cool',
    'A pair of astronauts will venture outside their orbital laboratory to repair a leaking coolant line.',
    'The first sign was a spray of silver flecks drifting past a window. A camera on the far end of the station traced them to a joint in the radiator. By sunrise the crew had shut a valve and switched off two racks of equipment.',
    'A spare line is already strapped to the hull. On Tuesday one astronaut will uncoil it while the other guides the loose end around a corner. A second trip outside will let the crew inspect the seal after a full day of use in orbit.',
    'A punctured glove cut short a rehearsal in the training pool. The tear was smaller than a grain of rice. Technicians found a sharp edge on the replica handrail and fitted a smooth cover. Both trainees now carry a spare pair of protective gloves.'],
  ['/roads', 'Motoring', 'Small electric cars take the mountain road',
    'We drove three compact hatchbacks over a snowy pass to see how far their batteries would take them.',
    'The smallest car reached the summit with a third of its charge left. An hour later, in the valley, the gauge showed nearly half a battery.',
    'The steep descent explained the surprise. Each time the driver eased off the accelerator, the motor acted as a generator and fed power back into the battery.'],
  ['/forest', 'Biology', 'How seedlings find gaps in the canopy',
    'A time-lapse study follows young maples chasing a narrow strip of sunlight across the forest floor.',
    'Every ten minutes, a camera under a cedar took a photograph of the same patch of ground. Over six weeks the seedlings leaned toward a clearing left by a fallen tree.',
    'The team rotated half the pots. Within two days, new growth on those plants had curled back toward the light.'],
  ['/ocean', 'Ocean', 'Listening to a reef after dark',
    'Underwater microphones pick up a chorus of tiny shrimp as the sun sets over a coral lagoon.',
    'The first clicks arrive just before dusk. A few minutes later the recording sounds like rain on a tin roof. Each snap comes from a bubble collapsing as a shrimp closes its claw.',
    'Divers placed a second recorder on a nearby stretch of bare sand. There the night was almost silent.'],
  ['/2026/12/29/health/what-a-dental-plan-actually-covers', 'Health', 'What dental insurance really covers',
    'A trip to the dentist can cost more than expected. We look at the price of a crown and the fine print of a typical plan.',
    'Mira thought the cost of her new crown would be split evenly with her insurer. Then the clinic explained that she had nearly reached her annual limit.',
    'In this example, a thousand dollars was the most the insurer would pay in a year. After two fillings and a root canal, only a small fraction of that amount remained.']
];

const art = [
  `<path fill="#142956" d="M0 0h400v200H0z"/><circle fill="#ff794d" cx="309" cy="61" r="36"/>
  <path fill="#8ad7d8" d="M0 115Q170 74 400 184v16H0"/>
  <path fill="#277da0" d="M0 122Q170 81 400 191v9H0"/>
  <path fill="#16446a" d="M0 170q90-60 167 30H0"/>
  <g fill="#fff"><path d="M28 34h2v2h-2zm36 36h2v2h-2zm150-40h2v2h-2zm163 76h2v2h-2zM104 21h2v2h-2z"/>
  <ellipse cx="176" cy="93" rx="162" ry="31" transform="rotate(-18 176 93)" fill="none" stroke="#fff9"/>
  <g transform="rotate(19 170 87)"><path d="M95 83h150v7H95zM166 51h8v73h-8z"/><path fill="#ffbd64" stroke="#142956" d="M90 59h60v54H90zm100 0h60v54h-60z"/>
  <path stroke="#142956" d="M120 59v54m100-54v54M90 77h60m40 0h60M90 95h60m40 0h60"/><rect x="158" y="64" width="24" height="44" rx="8"/></g></g>`,
  '<circle cx="210" cy="75" r="49" fill="#ffdb92"/><path fill="#b63a30" d="M0 65l220 78 180-84v141H0"/><path fill="#202c43" d="M0 130l190-23 210 37v56H0"/><path fill="#ffdb92" d="M195 108q110 32-52 92h95q40-75-43-92"/>',
  '<path fill="#105445" d="M120 18q-8 120 83 105Q210 20 120 18M280 56q-80-4-79 93 86 0 79-93"/><path fill="none" stroke="#efaf46" stroke-width="6" d="M142 49q68 75 58 151m0-45 54-66"/>',
  '<path fill="#227799" d="M0 20q220 172 400 0v180H0"/><path fill="#10395a" d="M0 180Q200 20 400 180v20H0"/><path fill="white" d="M155 66q46-38 78 0l19-16v32l-19-16q-32 40-78 0"/>',
  '<path fill="#98444a" d="M0 0h400v200H0z"/><circle fill="#ee956f" cx="200" cy="100" r="95"/><path fill="#fffceb" d="M200 45C135 10 119 58 146 99c10 16 11 67 31 68 13 0 7-51 23-51s10 51 23 51c20 0 21-52 31-68 27-41 11-89-54-54Z"/>'
];
const css = `
body{margin:auto;padding:0 5% 60px;max-width:1130px;background:#fffcf4;color:#142744;font:18px Georgia,serif}
header{display:flex;align-items:center;gap:15px;padding:24px 0;border-bottom:3px solid;margin-bottom:32px}
a{color:inherit;text-decoration:none}
a:hover{text-decoration:underline}
header a{font:bold clamp(28px,5vw,52px) Georgia;letter-spacing:-.06em;margin-right:auto}
header a:before{content:'◍';color:#de4c26;margin-right:8px}
small,b,button{font:bold 12px Arial,sans-serif}
small,b{text-transform:uppercase;letter-spacing:.1em;color:#a2381a}
button{color:inherit;border:1px solid;border-radius:20px;padding:8px 14px;background:none;cursor:pointer}
button:hover{background:#ffdfaf}
nav a{display:block;padding:12px}
nav{border:1px solid;padding:18px;color:inherit;background:#fffcf4}
.feed{display:grid;grid-template-columns:1.28fr 1fr;gap:24px 4%}
article:first-child{grid-row:span 4}
.feed .headline{display:block;font:bold 27px/1.03 Georgia;letter-spacing:-.035em;margin:9px 0}
article+article{border-bottom:1px solid #ccc;padding-bottom:14px}
svg{display:block;width:100%;margin-bottom:20px;background:#ff8561}
article+article svg{float:right;width:27%;aspect-ratio:1;margin:0 0 10px 14px}
.forest{background:#c5da96}.ocean{background:#70d5db}
h1,h2{letter-spacing:-.035em;line-height:1.03;margin:9px 0}
h1,article:first-child h2{font-size:clamp(34px,4vw,52px)}
p{line-height:1.45;margin:10px 0;color:#415063}
.read{max-width:690px;margin:auto;font-size:21px}
.read p{margin:22px 0}
@media(max-width:850px){.feed{display:block}article{margin-bottom:28px}}
@media(max-width:530px){small{max-width:62px;font-size:10px}header{gap:7px}button{padding:7px}}
`;

export default {
  fetch(request) {
    const path = new URL(request.url).pathname;
    const story = stories.find(s => s[0] === path);
    const feed = path === '/';
    const html = `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>${story?.[2] || 'Science & technology'} · Meridian</title><style>${css}</style>
<header><a href="/">Meridian</a><small>Sample edition</small><button popovertarget="topics">Search</button></header>
<nav popover id="topics"><b>Search by topic</b>${stories.map(([url,topic]) => `<a href="${url}">${topic}</a>`).join('')}</nav>
<main class="${feed ? 'feed' : 'read'}">${!feed && !story ? '<h1>Story not found</h1><a href="/">All stories</a>' :
stories.map(([url,topic,title,lead,...body], i) => !feed && path !== url ? '' :
`<article><svg aria-hidden="true" class="${url.slice(1)}" viewBox="0 0 400 200" preserveAspectRatio="xMidYMid slice">${art[i]}</svg>
<b>${topic}</b>${!feed ? `<h1>${title}</h1>` : topic === 'Health'
  ? `<a href="${url}"><div class="headline"><span data-editable="headline">${title}</span></div></a>`
  : `<h2><a href="${url}">${title}</a></h2>`}<p>${lead}</p>
${feed ? '' : body.map(p => `<p>${p}</p>`).join('') + '<a href="/">← All stories</a>'}</article>`).join('')}</main></html>`;
    return new Response(html, {status: feed || story ? 200 : 404, headers: {'Content-Type':'text/html;charset=UTF-8'}});
  }
};
