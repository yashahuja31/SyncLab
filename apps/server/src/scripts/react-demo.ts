// The shared JavaScript entry point is main.js, just like other JavaScript rooms.
export const reactEntry = `import React from 'react';
import { createRoot } from 'react-dom/client';
import Counter from './Counter.jsx';
import './style.css';

createRoot(document.getElementById('root')).render(React.createElement(Counter));
`;

export const reactFiles: Record<string, string> = {
  'Counter.jsx': `import React, { useState } from 'react';

export default function Counter() {
  const [count, setCount] = useState(0);
  return (
    <main>
      <h1>Click counter</h1>
      <p aria-live="polite">Count: {count}</p>
      <button onClick={() => setCount(value => value + 1)}>Add one</button>
      <button onClick={() => setCount(0)}>Reset</button>
    </main>
  );
}
`,
  'style.css': `:root { font-family: system-ui, sans-serif; color: #202e29; background: #f7faf8; }
main { max-width: 24rem; margin: 12vh auto; padding: 2rem; }
p { font-size: 1.5rem; font-variant-numeric: tabular-nums; }
button { font: inherit; padding: .5rem 1rem; margin-right: .5rem; cursor: pointer; }
`,
  'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Click counter</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/main.js"></script>
  </body>
</html>
`,
  'package.json':
    JSON.stringify(
      {
        name: 'react-click-counter',
        private: true,
        type: 'module',
        scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' },
        dependencies: { react: '19.2.0', 'react-dom': '19.2.0' },
        devDependencies: { vite: '7.3.1' },
      },
      null,
      2,
    ) + '\n',
  'README.md': `# React click counter

Open **Terminal → Start terminal** in this room. The shell opens in the project folder with Node.js and npm ready. Run:

\`\`\`sh
npm install
npm run dev
\`\`\`

Leave Vite running and select **Preview** above the terminal. Click **Add one** to increment the count or **Reset** to return to zero.

Edit the component in **Counter.jsx** or its appearance in **style.css**. Click **Sync room files**, then refresh the preview to see your changes. Use the room editor for changes you want to keep.

## Run on your computer

With Node.js 22.12 or later, run the same commands in the folder containing package.json. Open the local URL printed by Vite.

## Build and preview

Press Ctrl+C in the terminal to stop the development server. Run:

\`\`\`sh
npm run build
npm run preview
\`\`\`

Vite writes the production site to dist and serves that build for preview.
`,
};
