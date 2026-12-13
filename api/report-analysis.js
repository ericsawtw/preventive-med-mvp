const allowedTypes=new Set(['application/pdf','image/jpeg','image/png','image/webp']);
function send(res,status,body){res.status(status).setHeader('Content-Type','application/json; charset=utf-8').end(JSON.stringify(body))}
function outputText(json){if(typeof json.output_text==='string')return json.output_text;return (json.output||[]).flatMap(x=>x.content||[]).filter(x=>x.type==='output_text').map(x=>x.text).join('')}
function safeJson(text){return JSON.parse(String(text||'').replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,''))}
export default async function handler(req,res){
 if(req.method!=='POST')return send(res,405,{message:'只接受 POST 請求。'});
 if(!process.env.OPENAI_API_KEY)return send(res,503,{message:'健檢分析服務尚未完成安全連線，請稍後再試。'});
 try{
  const raw=typeof req.body==='string'?req.body:JSON.stringify(req.body||{});if(raw.length>4*1024*1024)return send(res,413,{message:'檔案內容太大，請縮小後再試。'});
  const body=typeof req.body==='string'?JSON.parse(req.body):req.body,files=Array.isArray(body?.files)?body.files:[];
  if(body?.consent!==true)return send(res,400,{message:'請先確認隱私同意。'});
  if(!/^\d{4}-\d{2}-\d{2}$/.test(body?.examDate||''))return send(res,400,{message:'請填寫健檢日期。'});
  if(!files.length||files.length>5)return send(res,400,{message:'請上傳 1 份 PDF 或最多 5 張照片。'});
  if(files.some(f=>!allowedTypes.has(f.type)||typeof f.data!=='string'||!f.data.startsWith(`data:${f.type};base64,`)))return send(res,400,{message:'檔案格式不支援或內容不完整。'});
  if(files.some(f=>f.type==='application/pdf')&&files.length!==1)return send(res,400,{message:'PDF 不可與其他檔案混合上傳。'});
  const fileContent=files.map(f=>f.type==='application/pdf'?{type:'input_file',filename:String(f.name||'report.pdf').slice(0,100),file_data:f.data,detail:'high'}:{type:'input_image',image_url:f.data,detail:'high'});
  const instructions=`健檢日期：${body.examDate}\n使用者最想了解：${String(body.question||'未指定').slice(0,500)}\n\n逐頁讀取報告。只擷取清楚可辨識的內容，不確定的欄位標示「無法確認」，不可猜數字、單位、參考範圍或診斷。先說整份報告主要表達什麼，再列出異常、接近界值或需結合背景判讀的項目；正常項目只保留有助於理解趨勢者。區分報告事實、一般健康資訊與仍需專業評估的部分。不得診斷、開藥、保證療效或推薦未經評估的療程。若報告明示危急值，或內容加上使用者描述可能涉及急症，列在 urgent；否則 urgent 為空陣列。只輸出 JSON。`;
  const input=[{role:'system',content:[{type:'input_text',text:'你是 Erica 預防醫學資訊助手，以繁體中文忠實整理健檢報告，不取代醫師診斷。只輸出有效 JSON，不使用 Markdown。結構：summary 字串；findings 陣列，每項含 key（穩定小寫英數代碼）、name、value（純數字字串，非數值可為原文）、unit、reference、status（high/low/borderline/normal/unknown）、interpretation；actions 字串陣列；questions 字串陣列；urgent 字串陣列；limitations 字串。'}]},{role:'user',content:[...fileContent,{type:'input_text',text:instructions}]}];
  const api=await fetch('https://api.openai.com/v1/responses',{method:'POST',headers:{Authorization:`Bearer ${process.env.OPENAI_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({model:process.env.OPENAI_MODEL||'gpt-4.1-mini',input,max_output_tokens:3500})}),json=await api.json();
  if(!api.ok){console.error('OpenAI report analysis failed',api.status,json?.error?.type||'unknown');return send(res,502,{message:'報告分析暫時失敗，請稍後再試。'});}
  const analysis=safeJson(outputText(json));if(!analysis||!Array.isArray(analysis.findings))throw Error('Invalid analysis shape');return send(res,200,{analysis});
 }catch(error){console.error('Report analysis error',error?.message||error);return send(res,500,{message:'目前無法完成這份報告的分析，請確認檔案清晰度後再試。'});}
}
