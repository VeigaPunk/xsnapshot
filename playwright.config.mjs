import { defineConfig } from '@playwright/test';
import { localOrigin } from './test-support/local-origin.mjs';
const origin = localOrigin();
const coreFlows = /(?:account-flow|agent-connect|account|usernames|sheet|journey|browser|gguf|model-benchmark|publication-recovery|recovery-page|security|snapshot-actions|privacy-ipv6|docker-status|section-navigation)\.spec\.mjs$/;
// One retry on CI only: Playwright 1.56.1's directory upload (`setInputFiles` /
// `fileChooser.setFiles` with a folder) occasionally never resolves on hosted
// runners although the page has finished the import (see VERIFICATION.md). A
// retried pass is reported as flaky, never as a clean pass. Local runs get none.
export default defineConfig({
 testDir:'./e2e',fullyParallel:false,workers:1,retries:process.env.CI?1:0,timeout:30000,
 use:{baseURL:origin,trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[
  {name:'desktop',use:{browserName:'chromium',viewport:{width:1440,height:1000}}},
  {name:'mobile',use:{browserName:'chromium',viewport:{width:390,height:844},isMobile:true}},
  {name:'narrow',use:{browserName:'chromium',viewport:{width:320,height:740},isMobile:true}},
  // Additional engines exercise complete high-impact flows, not a claim of
  // testing every browser/OS combination or real iOS Safari hardware.
  {name:'firefox',testMatch:coreFlows,timeout:60000,use:{browserName:'firefox',viewport:{width:1440,height:1000}}},
  {name:'webkit',testMatch:coreFlows,timeout:60000,use:{browserName:'webkit',viewport:{width:390,height:844},isMobile:true}},
 ],
 webServer:{command:'npm run dev',url:origin,reuseExistingServer:false,timeout:60000},
 reporter:[['list'],['html',{open:'never'}]],
});
