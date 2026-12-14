function send(res,status,body){
  res.status(status).setHeader('Content-Type','application/json; charset=utf-8').end(JSON.stringify(body));
}

export default async function handler(req,res){
  if(req.method==='GET'){
    return send(res,200,{
      enabled:false,
      message:'Erica 健檢報告的受保護分析服務尚未完成串接，請勿上傳真實報告。'
    });
  }
  if(req.method!=='POST')return send(res,405,{message:'只接受 GET 或 POST 請求。'});

  // Do not accept health-report bytes until the dedicated Erica worker,
  // authenticated user history, deletion, and cross-user isolation have all
  // passed end-to-end verification. In particular, this endpoint must not be
  // wired to a direct OPENAI_API_KEY call or expose Gateway operator secrets.
  return send(res,503,{
    message:'Erica 健檢報告的受保護分析服務尚未完成串接，請勿上傳真實報告。'
  });
}
