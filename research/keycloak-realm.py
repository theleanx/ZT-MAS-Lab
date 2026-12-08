import json,os
secret=os.environ["KC_TEST_SECRET"]
def client(name,tenant):
 return {"clientId":name,"enabled":True,"protocol":"openid-connect","publicClient":False,"secret":secret,"serviceAccountsEnabled":True,"standardFlowEnabled":False,"directAccessGrantsEnabled":False,"protocolMappers":[{"name":"ztmas-aud","protocol":"openid-connect","protocolMapper":"oidc-audience-mapper","config":{"included.custom.audience":"ztmas","access.token.claim":"true","id.token.claim":"false"}},{"name":"tenant","protocol":"openid-connect","protocolMapper":"oidc-hardcoded-claim-mapper","config":{"claim.name":"tenant","claim.value":tenant,"jsonType.label":"String","access.token.claim":"true","id.token.claim":"false"}}]}
print(json.dumps({"realm":"ztmas-ci","enabled":True,"sslRequired":"none","accessTokenLifespan":300,"clients":[client("tenant-a","A"),client("tenant-b","B")]}))
