# Room Booking and Guest Management

Phase 1 is one server-rendered NestJS TypeScript application using the Express adapter, Handlebars, Bootstrap 5, and vanilla JavaScript. It runs directly on Node.js and does not require Docker or a separate frontend application.

## Application Commands

| Command                    | Purpose                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------ |
| `npm run build`            | Compile the TypeScript application and copy view and static-asset directories into `dist`. |
| `npm start`                | Run the compiled application directly with `node dist/main.js`.                            |
| `npm test -- --runInBand`  | Run the Jest suite once, serially, and exit.                                               |
| `npm run test:browser`     | Run the Playwright Chromium suite once and exit.                                           |
| `npm run migration:show`   | Build and show pending and executed TypeORM migrations.                                    |
| `npm run migration:run`    | Build and apply pending TypeORM migrations.                                                |
| `npm run migration:revert` | Build and revert the most recently applied TypeORM migration.                              |
| `npm run bootstrap:admin`  | Build and run the one-time initial Administrator bootstrap command.                        |

The migration and bootstrap commands use the shared data source and bootstrap CLI modules added by their scheduled Phase 1 tasks. They do not run automatically when the HTTP application starts.

The required package scripts are `"test": "jest"` and `"test:browser": "playwright test"`. Playwright is scoped to `test/browser`, so its single-execution command does not discover Jest specs.
