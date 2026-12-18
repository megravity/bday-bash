import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import process from 'node:process';

export default defineConfig({
  plugins: [
    sveltekit({
      adapter: adapter(),
      paths: {
        base: process.argv.includes('dev') ? '' : (process.env.BASE_PATH as `/${string}` | undefined)
      }
    })
  ]
});
