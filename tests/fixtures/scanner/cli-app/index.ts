#!/usr/bin/env node
import { Command } from 'commander';
import chalk from 'chalk';

const program = new Command();

program
  .name('test-cli')
  .description('Test CLI application')
  .version('1.0.0');

program
  .command('hello [name]')
  .description('Say hello')
  .action((name = 'World') => {
    console.log(chalk.green(`Hello, ${name}!`));
  });

program
  .command('goodbye [name]')
  .description('Say goodbye')
  .option('-f, --force', 'Force goodbye')
  .action((name, options) => {
    const message = `Goodbye, ${name || 'World'}!`;
    console.log(options.force ? chalk.red(message) : chalk.blue(message));
  });

program.parse(process.argv);