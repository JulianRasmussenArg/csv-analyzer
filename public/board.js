import { setText } from './i18n.js';

export const stages = ['sent', 'in_progress', 'interview', 'offer', 'rejected'];

// Splits the applications into one column per stage, with the latest news first.
export function groupByStage(applications) {
  return stages.map((stage) => ({
    stage,
    applications: applications
      .filter((application) => application.stage === stage)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
  }));
}

export async function startBoard() {
  const board = document.querySelector('#board');
  const status = document.querySelector('#board-status');
  let applications;
  try {
    const response = await fetch('/samples/applications.json');
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    applications = await response.json();
  } catch (error) {
    console.error('Could not load the applications:', error);
    status.classList.add('error');
    setText(status, 'board.error');
    return;
  }

  const show = () => board.replaceChildren(...groupByStage(applications).map(createColumn));
  // Dates and news don't come from the locale files, so they are written again.
  document.addEventListener('languagechange', show);
  show();
}

function createColumn({ stage, applications }) {
  const column = document.createElement('section');
  const title = document.createElement('h3');
  const name = document.createElement('span');
  setText(name, `stage.${stage}`);
  const count = document.createElement('span');
  count.className = 'count';
  count.textContent = applications.length;
  title.append(name, ' ', count);
  column.append(title);

  if (applications.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    setText(empty, 'board.empty');
    column.append(empty);
    return column;
  }
  const list = document.createElement('ul');
  list.append(...applications.map(createCard));
  column.append(list);
  return column;
}

function createCard({ company, role, updatedAt, update }) {
  const language = document.documentElement.lang;
  const card = document.createElement('li');
  const title = document.createElement('strong');
  title.textContent = company;
  const position = document.createElement('p');
  position.textContent = role;
  const news = document.createElement('p');
  news.textContent = update[language];
  const date = document.createElement('time');
  date.className = 'hint';
  date.dateTime = updatedAt;
  // The date has no time zone, so it is read and written in UTC to keep the same day everywhere.
  date.textContent = new Date(updatedAt).toLocaleDateString(language, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  card.append(title, position, news, date);
  return card;
}
