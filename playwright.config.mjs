import { defineConfig } from '@playwright/test';
export default defineConfig({
 testDir:'./e2e',fullyParallel:false,workers:1,retries:0,timeout:30000,
 use:{baseURL:'http://127.0.0.1:8788',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[{name:'desktop',use:{viewport:{width:1440,height:1000}}},{name:'mobile',use:{viewport:{width:390,height:844},isMobile:true}},{name:'narrow',use:{viewport:{width:320,height:740},isMobile:true}}],
 webServer:{command:'npm run dev',url:'http://127.0.0.1:8788',reuseExistingServer:false,timeout:60000},
 reporter:[['list'],['html',{open:'never'}]],
});
