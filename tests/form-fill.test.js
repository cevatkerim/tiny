import test from 'node:test';
import assert from 'node:assert/strict';
import { continuesSpeaking, mayBeForm, nearest, parseForm, resolveSteps } from '../engine/form-fill.js';
import { coerce, parseDate, parseNumber, parseTime } from '../engine/form-values.js';

const options = (...labels) => labels.map(label => ({ label }));
let id = 0;
const field = (kind, label, more = {}) => ({ id: 'f' + ++id, kind, label, ...more });

// The fields of https://www.selenium.dev/selenium/web/web-form.html.
const selenium = [field('text', 'Text input'), field('password', 'Password', { locked: 'password' }),
  field('text', 'Textarea', { multiline: true }), field('text', 'Disabled input', { locked: 'disabled' }),
  field('text', 'Readonly input', { locked: 'readonly' }),
  field('select', 'Dropdown (select)', { options: [{ label: 'Open this select menu', blank: true }, ...options('One', 'Two', 'Three')] }),
  field('list', 'Dropdown (datalist)', { options: options('San Francisco', 'New York', 'Seattle') }),
  field('file', 'File input', { locked: 'file' }), field('checkbox', 'Checked checkbox'), field('checkbox', 'Default checkbox'),
  field('radio', '', { options: options('Checked radio', 'Default radio') }), field('color', 'Color picker'),
  field('datedText', 'Date picker'), field('range', 'Example range', { min: 0, max: 10 })];
// The fields of https://formfillerapp.com/tools/test-form/ that matter here.
const profile = [field('text', 'First name'), field('text', 'Last name'), field('email', 'Email address'),
  field('password', 'Password', { locked: 'password' }), field('tel', 'Phone number'), field('date', 'Date of birth'),
  field('radio', 'Gender', { options: options('Female', 'Male', 'Other', 'Prefer not to say') }), field('text', 'City'),
  field('select', 'Country', { options: options('United States', 'Turkey', 'Other') }), field('text', 'Company'),
  field('select', 'Company size', { options: options('1–10', '11–50') }), field('number', 'Age'),
  field('checks', 'Interests', { multiple: true, options: options('Product updates', 'Tutorials', 'Events') }),
  field('text', 'Message', { multiline: true }), field('checkbox', 'I agree to the terms and conditions')];

async function fill(text, fields, { at, voice } = {}) {
  const plan = parseForm(text, fields, voice);
  if (!plan) return null;
  const current = fields.find(f => f.label === at)?.id;
  const steps = await resolveSteps(plan.steps, fields, current);
  return steps.map(({ op, field, raw, checked }) => {
    const name = field?.label ?? null;
    if (op === 'check') return [name, checked];
    if (op === 'focus' || op === 'clear') return [name, op];
    if (op === 'append') return [name, raw];
    if (!field) return [name];
    const value = coerce(field, raw);
    return [name, value.value ?? value.options?.map(i => field.options[i].label).join('+') ?? value.checked ?? value.error];
  });
}
const expect = async (text, fields, result, options) => assert.deepEqual(await fill(text, fields, options), result, text);

test('the requested sequence lands on the right fields by label, type and position', async () => {
  await expect('Text input should be Jack', selenium, [['Text input', 'Jack']]);
  await expect('next field should be Ryan123', selenium, [['Password', 'Ryan123']], { at: 'Text input' });
  await expect("From the first dropdown, select 'two'", selenium, [['Dropdown (select)', 'Two']], { at: 'Password' });
  await expect('Next one is New York', selenium, [['Dropdown (datalist)', 'New York']], { at: 'Dropdown (select)' });
  await expect('Pick January 31, 2027 from the next date field', selenium, [['Date picker', '01/31/2027']], { at: 'Dropdown (datalist)' });
  await expect('next field', selenium, [['Dropdown (select)', 'focus']], { at: 'Textarea' });
  await expect('next date field is today', selenium, [[null]], { at: 'Example range' });
});

test('one sentence can fill several fields, with or without punctuation', async () => {
  const filled = phone => [['First name', 'Kerim'], ['Last name', 'Ryan'], ['Phone number', phone], ['Gender', 'Male']];
  await expect("Let's fill the form... First name is Kerim..... Last name is Ryan.... my phone number 456 55 00 and I'm a male", profile, filled('456 55 00'));
  await expect("let's fill out the form first name is Kerim last name is Ryan my phone number 456 55 00 and i'm a male", profile, filled('456 55 00'));
  await expect("Let's fill the form. First name is Kerim. Last name is Ryan. My phone number, 456-55-00, and I'm a male.", profile, filled('456-55-00'));
  await expect('Company is State Street and city is Boston', profile, [['Company', 'State Street'], ['City', 'Boston']]);
  await expect('City is St. Louis', profile, [['City', 'St. Louis']]);
});

test('dictation is kept as spoken, including words that look like commands', async () => {
  await expect("Focus on Message field. Dictate 'blah blah blah blah'", profile, [['Message', 'focus'], ['Message', "'blah blah blah blah'"]]);
  await expect("Focus on the message field and dictate I don't know. Never mind!", profile, [['Message', 'focus'], ['Message', "I don't know. Never mind!"]]);
  await expect('Dictate hello into the message field', profile, [['Message', 'hello']]);
  await expect('Message is please come and pick me up in town', profile, [['Message', 'please come and pick me up in town']]);
  await expect('Message is Hello. How are you?', profile, [['Message', 'Hello. How are you?']]);
});

test('an explicit assignment keeps every sentence of its value', async () => {
  await expect('Set Message to Call me at 555-1234. I need help.', profile, [['Message', 'Call me at 555-1234. I need help.']]);
  await expect('Enter Kerim as first name. Thank you', profile, [['First name', 'Kerim'], [null]]);
});

test('a position counts individual choices when checking one', async () => {
  const option = async (text, at) => {
    const [step] = await resolveSteps(parseForm(text, profile).steps, profile, at);
    return [step.field?.label, step.option];
  };
  assert.deepEqual(await option('check first radio button'), ['Gender', [0]]);
  assert.deepEqual(await option('check the second checkbox'), ['Interests', [1]]);
  assert.deepEqual(await option('check the last checkbox'), ['I agree to the terms and conditions', undefined]);
});

test('common equivalents, descriptions and existing values identify a field', async () => {
  await expect('My surname is Ryan', profile, [['Last name', 'Ryan']]);
  await expect("I'm 35 years old", profile, [['Age', '35']]);
  await expect('I was born on May 3, 1990', profile, [['Date of birth', '1990-05-03']]);
  await expect('Country is USA', profile, [['Country', 'United States']]);
  await expect('Interests are tutorials and events', profile, [['Interests', 'Tutorials+Events']]);
  await expect('agree to the terms and conditions', profile, [['I agree to the terms and conditions', true]]);
  await expect("I'm a male and agree to the terms", profile, [['Gender', 'Male'], ['I agree to the terms and conditions', true]]);
  await expect('uncheck default checkbox', selenium, [['Default checkbox', false]]);
  const unclear = [field('text', 'Contact A', { value: 'kerim@example.com' }), field('text', 'Contact B', { value: '+49 30 123 45 67' }), field('text', 'Alias', { value: 'Jack' })];
  await expect('Email is ada@example.com', unclear, [['Contact A', 'ada@example.com']]);
  await expect('Phone number is 456 55 00', unclear, [['Contact B', '456 55 00']]);
  await expect('Change Jack to John', unclear, [['Alias', 'John']]);
});

test('clipped speech still works, and a real label is never rewritten', async () => {
  const voice = true;
  await expect('The tax field should be Ryan 123.', selenium, [['Password', 'Ryan 123']], { at: 'Text input', voice });
  await expect('Ext one is New York.', selenium, [['Dropdown (datalist)', 'New York']], { at: 'Dropdown (select)', voice });
  await expect('Run the first drop-down, select two.', selenium, [['Dropdown (select)', 'Two']], { voice });
  await expect('Like January 31, 2027, from the next date field.', selenium, [['Date picker', '01/31/2027']], { voice });
  await expect('August on Message Field. Dickhead, blah blah.', profile, [['Message', 'focus'], ['Message', 'blah blah.']], { voice });
  const tax = [field('text', 'Name'), field('text', 'Tax field'), field('text', 'City')];
  await expect('Tax field should be 12', tax, [['Tax field', '12']], { at: 'Tax field', voice });
});

test('navigation, questions and refusals are not form commands', () => {
  for (const text of ['Notifications', 'Open Products', 'Country music', 'Company news', 'Where is the company?', 'What is the message?',
    'Show me the message field', 'Find an article about cars', "Don't fill in the form", 'Cancel', 'Products in the menu']) {
    assert.equal(mayBeForm(text) && parseForm(text, profile), mayBeForm(text) ? null : false, text);
  }
  assert.equal(parseForm('The weather is nice', profile).sure, false);
});

test('only an opening or dictation extends the pause', () => {
  for (const text of ["Let's fill the form", 'fill out this form first name', 'Focus on message. Dictate hello', 'Message field']) assert.ok(continuesSpeaking(text), text);
  for (const text of ['Where is billing', 'First name is Kerim', 'Notifications']) assert.ok(!continuesSpeaking(text), text);
});

test('meaning needs both closeness and a clear lead', async () => {
  const vectors = { job: [1, 0, 0], title: [0.9, 0.3, 0], city: [0, 0, 1], role: [0.9, 0.31, 0] };
  const embed = async words => words.map(word => vectors[word]);
  assert.equal(await nearest('job', ['city', 'title'], embed), 1);
  assert.equal(await nearest('job', ['role', 'title'], embed), -1);
  assert.equal(await nearest('job', ['city'], embed), -1);
});

test('values are converted or refused, never guessed', () => {
  const day = (year, month, day) => ({ year, month, day });
  assert.deepEqual(parseDate('January thirty first twenty twenty seven'), day(2027, 1, 31));
  assert.deepEqual(parseDate('the 31st of January 2027'), day(2027, 1, 31));
  assert.deepEqual(parseDate('3/4/2027'), day(2027, 3, 4));
  assert.deepEqual(parseDate('3/4/2027', { dayFirst: true }), day(2027, 4, 3));
  assert.equal(parseDate('February 30, 2027'), null);
  assert.equal(parseNumber('two thousand twenty seven'), 2027);
  assert.equal(parseNumber('five or six'), null);
  assert.equal(parseNumber('one hundred five'), 105);
  assert.equal(parseNumber('one hundred and five'), 105);
  assert.equal(parseNumber('three hundred forty two'), 342);
  assert.equal(parseTime('3:30 pm'), '15:30');
  assert.deepEqual(coerce(field('email', 'Email'), 'kerim at example dot com.'), { value: 'kerim@example.com' });
  assert.ok(coerce(field('email', 'Email'), 'kerim').error);
  assert.deepEqual(coerce(field('tel', 'Phone'), 'four five six double five zero zero'), { value: '4565500' });
  assert.ok(coerce(field('range', 'Range', { min: 0, max: 10 }), 'eleven').error);
  assert.deepEqual(coerce(profile[6], 'female'), { options: [0] });
  assert.deepEqual(coerce(field('datedText', 'Date', { format: 'dd.mm.yyyy' }), 'January 31, 2027'), { value: '31.01.2027' });
});
