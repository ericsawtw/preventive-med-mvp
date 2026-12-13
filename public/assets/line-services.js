function goBack(){if(history.length>1)history.back();else location.href='/'}
function copyText(id,b){const e=document.getElementById(id),o=b.textContent,t=e.value||e.textContent;const done=()=>{b.textContent='已複製；尚未送出';setTimeout(()=>b.textContent=o,2200)},fail=()=>{b.textContent='複製失敗，請長按文字手動複製';setTimeout(()=>b.textContent=o,3200)};if(navigator.clipboard&&window.isSecureContext)navigator.clipboard.writeText(t).then(done).catch(fail);else{try{e.focus();e.select();document.execCommand('copy')?done():fail()}catch(_){fail()}}}
const contactParams=new URLSearchParams(location.search),contactQuestion=contactParams.get('question'),contactTopic=contactParams.get('topic');
const contactQuestionField=document.getElementById('question'),contactTopicField=document.getElementById('topic');
if(contactQuestionField&&contactQuestion)contactQuestionField.value=contactQuestion;
if(contactTopicField&&contactTopic){const matched=[...contactTopicField.options].find(option=>option.textContent===contactTopic);if(matched)contactTopicField.value=matched.value}
