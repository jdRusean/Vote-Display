'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const dist=path.join(root,'dist');
const source=path.join(dist,'desktop-source');
const output=path.join(dist,'desktop');
function checked(target){const resolved=path.resolve(target);if(!resolved.startsWith(dist+path.sep)||resolved===dist)throw new Error('Build path escaped dist');return resolved;}
async function build(){
  if(!fs.existsSync(path.join(root,'desktop','icon.ico')))throw new Error('Run scripts/create-icon.ps1 first');
  if(!fs.existsSync(path.join(root,'config','google-oauth.json')))throw new Error('Install desktop OAuth credentials before packaging');
  fs.mkdirSync(dist,{recursive:true});
  if(fs.existsSync(source))fs.rmSync(checked(source),{recursive:true,force:true});
  fs.mkdirSync(path.join(source,'config'),{recursive:true});
  for(const name of ['lib','public','desktop'])fs.cpSync(path.join(root,name),path.join(source,name),{recursive:true});
  for(const name of ['server.js','package.json'])fs.copyFileSync(path.join(root,name),path.join(source,name));
  fs.copyFileSync(path.join(root,'config','google-oauth.json'),path.join(source,'config','google-oauth.json'));
  checked(path.join(output,'Vote Stream Studio-win32-x64'));
  const {packager}=await import('@electron/packager');
  const folders=await packager({dir:source,out:output,name:'Vote Stream Studio',platform:'win32',arch:'x64',
    electronVersion:require('../package.json').devDependencies.electron,overwrite:true,asar:true,prune:false,
    icon:path.join(root,'desktop','icon.ico'),appVersion:require('../package.json').version,
    executableName:'Vote Stream Studio',win32metadata:{ProductName:'Vote Stream Studio',FileDescription:'Vote Stream Studio',CompanyName:'Vote Stream Studio'}});
  const folder=folders[0];
  fs.copyFileSync(path.join(root,'DESKTOP-START-HERE.txt'),path.join(folder,'START HERE.txt'));
  const zip=path.join(dist,'Vote Stream Studio Desktop Windows.zip');
  const command='Compress-Archive -LiteralPath $env:VOTE_PACKAGE_FOLDER -DestinationPath $env:VOTE_PACKAGE_ZIP -CompressionLevel Optimal -Force';
  const result=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{stdio:'inherit',windowsHide:true,
    env:{...process.env,VOTE_PACKAGE_FOLDER:folder,VOTE_PACKAGE_ZIP:zip,PSModulePath:path.join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','Modules')}});
  if(result.status!==0)throw new Error('Could not create desktop ZIP');
  console.log('Desktop executable:',path.join(folder,'Vote Stream Studio.exe'));
  console.log('Shareable ZIP:',zip);
}
build().catch(error=>{console.error(error);process.exitCode=1;});
