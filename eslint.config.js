import flandre from '@flandredaisuki/eslint-config';

/** @type {((typeof flandre.preset)[number] | { ignores: string[] })[]} */
const config = [
  { ignores: ['dist'] },
  ...flandre.preset,
];

export default config;
