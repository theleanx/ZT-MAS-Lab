"""Real CPU inference adapter, not a stub. Synthetic requests only."""
from http.server import HTTPServer, BaseHTTPRequestHandler
import json, os, time
import torch
from transformers import AutoTokenizer, AutoModelForCausalLM
name = os.environ.get("ZT_MODEL_ID", "HuggingFaceTB/SmolLM2-135M-Instruct")
revision = os.environ.get("ZT_MODEL_REVISION", "main")
torch.set_num_threads(2)
torch.manual_seed(7)
tokenizer = AutoTokenizer.from_pretrained(name, revision=revision, trust_remote_code=False)
model = AutoModelForCausalLM.from_pretrained(name, revision=revision, trust_remote_code=False).eval()
print("MODEL_READY " + json.dumps({"name":name,"revision":getattr(model.config,"_commit_hash",None),"torch":torch.__version__}), flush=True)
class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != "/v1/chat/completions":
            self.send_error(404)
            return
        try:
            length=int(self.headers.get("Content-Length","0"))
            if length < 1 or length > 65536:
                self.send_error(413)
                return
            req=json.loads(self.rfile.read(length))
            prompt=tokenizer.apply_chat_template(req["messages"], tokenize=False, add_generation_prompt=True)
            tokens=tokenizer(prompt,return_tensors="pt",add_special_tokens=False)
            start=time.perf_counter()
            with torch.inference_mode():
                generated=model.generate(**tokens,max_new_tokens=64,do_sample=False,pad_token_id=tokenizer.eos_token_id)
            completion=generated[0][tokens["input_ids"].shape[1]:]
            text=tokenizer.decode(completion,skip_special_tokens=True)
            print("INFERENCE "+json.dumps({"latencyMs":round((time.perf_counter()-start)*1000,2),"inputTokens":int(tokens["input_ids"].shape[1]),"outputTokens":int(len(completion)),"output":text}),flush=True)
            body=json.dumps({"choices":[{"message":{"content":text}}]}).encode()
            self.send_response(200)
            self.send_header("Content-Type","application/json")
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except Exception as error:
            print("INFERENCE_ERROR "+str(error),flush=True)
            self.send_error(500)
HTTPServer(("127.0.0.1",8765),Handler).serve_forever()
