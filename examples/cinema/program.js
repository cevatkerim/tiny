// The cinema owns the data and validates every invocation, regardless of client.
export const films = [
  { title: 'Afterglow', poster: 'afterglow', genre: 'Romance', minutes: 103, director: 'Elena Costa',
    story: 'Two strangers meet on the last ferry of the summer. With one night left in the city, they follow a roll of unfinished photographs through the streets.' },
  { title: 'Low Tide', poster: 'low-tide', genre: 'Mystery', minutes: 96, director: 'Iris Bell',
    story: 'A lighthouse keeper finds a set of footprints leading out of the sea. Each night the tide brings a new clue to a disappearance on the cliffs.' },
  { title: 'Night Train', poster: 'night-train', genre: 'Thriller', minutes: 112, director: 'Jonas Reed',
    story: 'A sleeper train crosses the mountains without stopping. When a passenger vanishes, a conductor must piece together the journey before dawn.' },
];

const schedule = [
  ['Afterglow', '18:15', 12, 8, true], ['Afterglow', '20:30', 14, 1, false],
  ['Low Tide', '17:45', 10, 5, false], ['Low Tide', '20:15', 12, 4, true],
  ['Night Train', '19:00', 14, 0, true], ['Night Train', '21:30', 15, 7, false],
];
export const shows = schedule.map(([film, time, price, seats, captions]) => ({ film, time, price, seats, captions }));
export const timeLabel = time => (Number(time.slice(0, 2)) - 12) + time.slice(2) + ' PM';

const title = { type: 'string', enum: films.map(f => f.title) };
const seats = { description: 'Number of people', type: 'integer', minimum: 1, maximum: 8 };
const clock = { type: 'string', pattern: '^([01][0-9]|2[0-3]):[0-5][0-9]$', description: 'Local 24-hour time, HH:MM' };

// Registration schemas document the API. Check the same constraints at the
// application boundary, including when a browser calls the tool directly.
// Optional phrase hints prefill the review form in Tiny. Other WebMCP clients
// can use the standard tool name, description and schema independently.
const phrases = {
  find_screenings: ['{seats} seats after {after:pm}', '{seats} tickets after {after:pm}',
    '{seats} seats after {after:pm} up to {maxPrice}', 'showtimes for {film}', 'when is {film} playing'],
  film_details: ['what is {film} about', "what's {film} about", 'tell me about {film}', 'who directed {film}', 'how long is {film}'],
  prepare_visit: ['plan {film} at {time:pm} for {seats}', 'plan {seats} seats for {film} at {time:pm}'],
};

function tool(name, description, properties, required, run) {
  const inputSchema = { type: 'object', properties, required, additionalProperties: false, 'x-tiny-commands': phrases[name] };
  return { name, description, inputSchema, annotations: { readOnlyHint: name !== 'prepare_visit' }, async execute(args, { signal } = {}) {
    signal?.throwIfAborted();
    if (!args || typeof args !== 'object' || Array.isArray(args) ||
        required.some(key => !Object.hasOwn(args, key))) throw new Error('Missing tool inputs');
    for (const [key, value] of Object.entries(args)) {
      if (!Object.hasOwn(properties, key)) throw new Error('Unexpected tool input');
      const rule = properties[key];
      const valid = rule.type === 'integer'
        ? Number.isInteger(value) && value >= rule.minimum && value <= rule.maximum
        : typeof value === rule.type;
      if (!valid || (rule.enum && !rule.enum.includes(value)) ||
          (rule.pattern && !new RegExp(rule.pattern).test(value))) throw new Error('Invalid ' + key);
    }
    return run(args);
  } };
}

export function cinemaTools(review) {
  return [
    tool('find_screenings', 'Find available screenings tonight. Prices are per seat in USD. Times are local.',
      { film: title, after: clock, seats, captions: { type: 'boolean', description: 'Filter by caption availability' }, maxPrice: { type: 'integer', description: 'USD per seat', minimum: 0, maximum: 999 } }, [],
      ({ film, after, seats = 1, captions, maxPrice = Infinity }) => {
        const times = shows.filter(show => (!film || show.film === film) && (!after || show.time > after) &&
          show.seats > 0 && (captions === undefined || captions === show.captions) && show.price <= maxPrice)
          .sort((a, b) => a.time.localeCompare(b.time));
        return {
          screenings: times.filter(show => show.seats >= seats).map(show => ({ ...show })),
          limited: times.filter(show => show.seats < seats).map(({ film, time, seats }) => ({ film, time, seats })),
        };
      }),
    tool('film_details', 'Look up the director, runtime and synopsis of one film.', { film: title }, ['film'],
      ({ film }) => {
        const { director, story, minutes, genre } = films.find(item => item.title === film);
        return { film, director, story, minutes, genre };
      }),
    tool('prepare_visit', 'Open a preview for the visitor to review. Never purchases or reserves seats.',
      { film: title, time: clock, seats }, ['film', 'time', 'seats'],
      ({ film, time, seats }) => {
        const show = shows.find(s => s.film === film && s.time === time);
        if (!show || show.seats < seats) return { available: false };
        const draft = { film, time, seats, total: seats * show.price };
        review(draft);
        return { available: true, ...draft, status: 'awaiting review' };
      }),
  ];
}
