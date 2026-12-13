#!/usr/bin/env node
import 'dotenv/config';
import { Command } from 'commander';
import pkg from '../package.json';
import { initCommand } from './cli/init';
import { updateCommand } from './cli/update';
import { diffCommand } from './cli/diff';
import { configCommand } from './cli/config';

const program = new Command();

program
  .name('docweaver')
  .description('AI-powered README generator for your codebase')
  .version(pkg.version);

function handleError(err: unknown): void {
  const message = err instanceof Error ? err.message : String(err);
  console.error('❌ Error:', message);
  process.exit(1);
}

function runCommand<T>(handler: (options: T) => Promise<void>): (options: T) => Promise<void> {
  return async (options: T) => {
    try {
      await handler(options);
    } catch (err) {
      handleError(err);
    }
  };
}

program
  .command('init')
  .description('Generate README from scratch')
  .option('--output <path>', 'Output file path')
  .option('--template <name>', 'Select README template style (e.g. minimal, detailed)')
  .option('--language <lang>', 'Output language (zh/en); auto-detected from existing README')
  .option('--dry-run', 'Preview without writing')
  .option('--preview', 'Alias of --dry-run')
  .action(runCommand(initCommand));

program
  .command('update')
  .description('Incrementally update existing README')
  .option('--output <path>', 'README file path to update')
  .option('--template <name>', 'Select README template style (e.g. minimal, detailed)')
  .option('--language <lang>', 'Output language (zh/en); auto-detected from existing README')
  .option('--force', 'Force overwrite all content')
  .option('--preview', 'Preview changes without writing')
  .option('--dry-run', 'Alias of --preview')
  .action(runCommand(updateCommand));

program
  .command('diff')
  .description('Show diff between existing and new README')
  .option('--source <path>', 'Source README path')
  .option('--output <path>', 'Same as --source; symmetric with update --output')
  .option('--template <name>', 'Select README template style (e.g. minimal, detailed)')
  .option('--language <lang>', 'Output language (zh/en); auto-detected from source README')
  .option('--exit-code', 'Exit with code 1 when differences are detected')
  .action(runCommand(diffCommand));

program
  .command('config')
  .description('Manage configuration')
  .option('--set-key <key>', 'Set API Key')
  .option('--set-model <model>', 'Set default model')
  .option('--set-base-url <url>', 'Set API base URL')
  .option('--global', 'Use user-level config instead of project config')
  .action(runCommand(configCommand));

if (process.argv.slice(2).length === 0) {
  program.help();
}

program.parse();
