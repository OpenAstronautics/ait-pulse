// Trust only the public certificate created by this isolated test center.
'use strict';
const {X509Certificate}=require('node:crypto');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {createSecureContext}=require('node:tls');

module.exports=function centerTLS(directory,pin){
 const cert=new X509Certificate(readFileSync(join(directory,'pulse.pem')));
 if(cert.fingerprint256.replaceAll(':','').toLowerCase()!==pin.toLowerCase() ||
    cert.checkIP('127.0.0.1')!=='127.0.0.1'){
  throw Error('Unexpected loopback certificate or fingerprint');
 }
 return createSecureContext({ca:cert.toString(),minVersion:'TLSv1.2'});
};
