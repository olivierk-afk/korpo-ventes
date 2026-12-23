// Les styles Tailwind sont préparés d'avance : voir outils/styles.sh
// La palette et les arrondis restent définis dans theme.js
global.tailwind = {};
require('../theme.js');
module.exports = { ...global.tailwind.config, content: ['./index.html', './js/**/*.js', './guide.js', './route-optimizer.js'] };
