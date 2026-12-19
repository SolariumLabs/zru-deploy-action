import axios from "axios";
const core = require("@actions/core");

// Uses the customer API (/v1): find the instance, get a price quote, deploy with the quote, wait.
const base_url = `${core.getInput("api_endpoint", { required: false })}/v1`;
const timeout = core.getInput("timeout", { required: false });
const api_key = core.getInput("api_key", { required: true });
const solution_id = Number(core.getInput("solution_id", { required: false }) || 0);
const parameters = JSON.parse(core.getInput("parameters", { required: true }));
const headers = { Authorization: api_key, "Content-Type": "application/json" };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const findInstance = async () => {
	const { data } = await axios.get(`${base_url}/instances`, { headers });
	return data.find((i) => i.name === parameters.name);
};

const deploy = async () => {
	try {
		if (!parameters.name) throw new Error("parameters must include the instance name");

		// An existing instance is updated in place. A missing one is only created when solution_id is given.
		const existing = await findInstance();
		const solutionId = existing ? existing.solutionId : solution_id;
		if (!solutionId) {
			throw new Error(
				`Instance "${parameters.name}" does not exist. Create it first (portal or the solarium CLI) or pass solution_id.`
			);
		}

		const request = { solutionId, parameters };
		const quote = await axios.post(`${base_url}/quotes`, request, { headers });
		console.log(
			`Price: ${quote.data.price} ${quote.data.currency} per ${String(quote.data.billingPeriod).toLowerCase().replace(/_/g, " ")}`
		);
		await axios.post(
			`${base_url}/deployments`,
			{ ...request, quoteToken: quote.data.quoteToken },
			{ headers }
		);
		console.log("Started deployment...");
		await sleep(10000);

		for (let i = 0; ; i++) {
			let instance;
			try {
				instance = await findInstance();
			} catch (error) {
				console.error(`Error fetching details of deployment: ${error}. Retrying...`);
			}
			const state = instance && instance.status;
			if (state) console.log(`Current state: ${state}`);

			if (state && state.toUpperCase() === "DEPLOYED") {
				console.log("Deployed successfully!");
				core.setOutput("deployment_output", JSON.stringify(instance.output));
				return;
			}
			if (state && state.toUpperCase() === "FAILED") {
				throw new Error("Instance failed to deploy in ZRU");
			}
			if (i > timeout * 6) {
				core.setOutput("deployment_output", `Timing out after ${timeout} minutes.`);
				throw new Error(`Instance deployment timed out after ${timeout} minutes`);
			}
			await sleep(10000);
		}
	} catch (e) {
		// Show what the API said (e.g. a changed price or an invalid parameter), not just "status code 409".
		const apiMessage = e.response?.data?.message;
		core.setFailed(
			`Deployment failed: ${apiMessage ? `${apiMessage} (HTTP ${e.response.status})` : e}`
		);
	}
};

deploy();
